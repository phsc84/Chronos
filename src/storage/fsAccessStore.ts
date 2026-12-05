/** File System Access mode (§8.2), including the resolution of the data root (§5). */
import { MAX_FILE_SIZE, SCHEMA_VERSION, USER_ID_PATTERN } from '../domain/model.ts';
import { schemaVersionProblem } from '../domain/validation.ts';
import { TextStore } from './DataStore.ts';
import { DataFileError, MAX_FILE_SIZE_TEXT, parseJson } from './serialization.ts';

export const DATA_FOLDER = 'chronos-data';
export const MARKER_FILE = 'chronos.json';

/** `NotFoundError` or `TypeMismatchError`: the entry doesn't exist. */
export function isNotFound(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'TypeMismatchError');
}

async function orNull<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function readFile(dir: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  const handle = await orNull(dir.getFileHandle(name));
  if (!handle) return null;
  try {
    const file = await handle.getFile();
    if (file.size > MAX_FILE_SIZE) {
      throw new DataFileError(name, [{ message: `the file is larger than ${MAX_FILE_SIZE_TEXT}` }]);
    }
    return await file.text();
  } catch (error) {
    if (error instanceof DataFileError) throw error;
    if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
      throw new Error(`No permission to read ${name}. Reload Chronos and allow access to the folder.`, {
        cause: error,
      });
    }
    throw new Error(`File not available offline: ${name}. Set the Chronos folder to “Always keep on this device”.`, {
      cause: error,
    });
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, text: string): Promise<void> {
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
}

const RETRY_DELAYS = [100, 300, 1000];

/** The file is briefly held by another process (OneDrive sync, virus scanner). */
function isBusy(error: unknown): boolean {
  return (
    error instanceof DOMException && (error.name === 'InvalidStateError' || error.name === 'NoModificationAllowedError')
  );
}

export async function writeWithRetry(
  dir: FileSystemDirectoryHandle,
  name: string,
  text: string,
  delays: readonly number[] = RETRY_DELAYS,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await writeFile(dir, name, text);
      return;
    } catch (error) {
      const delay = delays[attempt];
      if (delay === undefined || !isBusy(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** Whether the folder contains a `chronos*.html` file (also `.htm`, in any letter case). */
export async function containsApp(dir: FileSystemDirectoryHandle): Promise<boolean> {
  for await (const [name, entry] of dir.entries()) {
    if (entry.kind === 'file' && /^chronos.*\.html?$/i.test(name)) return true;
  }
  return false;
}

async function hasMarker(dir: FileSystemDirectoryHandle): Promise<boolean> {
  const text = await readFile(dir, MARKER_FILE);
  if (text === null) return false;
  const marker = parseJson(text, MARKER_FILE) as { type?: unknown; schemaVersion?: unknown } | null;
  if (marker?.type !== 'chronos-data') throw new DataFileError(MARKER_FILE, [{ message: 'not a Chronos marker file' }]);
  const problem = schemaVersionProblem(marker.schemaVersion);
  if (problem) throw new DataFileError(MARKER_FILE, [{ message: problem }]);
  return true;
}

/** Left over from a failed creation: only an empty marker file and `.crswap` files, or nothing. */
async function isLeftover(dir: FileSystemDirectoryHandle): Promise<boolean> {
  for await (const [name, entry] of dir.entries()) {
    if (entry.kind !== 'file') return false;
    if (name.endsWith('.crswap')) continue;
    if (name !== MARKER_FILE || (await entry.getFile()).size > 0) return false;
  }
  return true;
}

export type DataRootState =
  { kind: 'absent' } | { kind: 'root'; root: FileSystemDirectoryHandle } | { kind: 'unmarked' };

export async function findDataRoot(appFolder: FileSystemDirectoryHandle): Promise<DataRootState> {
  const dir = await orNull(appFolder.getDirectoryHandle(DATA_FOLDER));
  if (!dir || (await isLeftover(dir))) return { kind: 'absent' };
  return (await hasMarker(dir)) ? { kind: 'root', root: dir } : { kind: 'unmarked' };
}

export async function createDataRoot(
  appFolder: FileSystemDirectoryHandle,
  createdAt: string,
): Promise<FileSystemDirectoryHandle> {
  try {
    const dir = await appFolder.getDirectoryHandle(DATA_FOLDER, { create: true });
    await writeWithRetry(
      dir,
      MARKER_FILE,
      `${JSON.stringify({ type: 'chronos-data', schemaVersion: SCHEMA_VERSION, createdAt })}\n`,
    );
    return dir;
  } catch (error) {
    const reason = error instanceof DOMException ? `${error.message} (${error.name})` : String(error);
    throw new Error(
      `Chronos couldn’t create “${DATA_FOLDER}” with ${MARKER_FILE} in “${appFolder.name}”: ${reason}. Check that you may create and change files in this folder, then select it again.`,
      { cause: error },
    );
  }
}

export class FsAccessStore extends TextStore {
  readonly mode = 'fs-access' as const;
  private readonly root: FileSystemDirectoryHandle;
  private readonly label: string | undefined;

  constructor(root: FileSystemDirectoryHandle, label?: string) {
    super();
    this.root = root;
    this.label = label;
  }

  get location(): string {
    return this.label ?? this.root.name;
  }

  private userDir(userId: string): Promise<FileSystemDirectoryHandle | null> {
    return orNull(this.root.getDirectoryHandle(userId));
  }

  protected async read(userId: string, name: string): Promise<string | null> {
    const dir = await this.userDir(userId);
    return dir ? readFile(dir, name) : null;
  }

  protected async write(userId: string, name: string, text: string): Promise<void> {
    await writeWithRetry(await this.root.getDirectoryHandle(userId, { create: true }), name, text);
  }

  async listUsers(): Promise<string[]> {
    const users: string[] = [];
    for await (const [name, entry] of this.root.entries()) {
      if (entry.kind === 'directory' && USER_ID_PATTERN.test(name)) users.push(name);
    }
    return users.sort();
  }

  async listFiles(userId: string): Promise<string[]> {
    const dir = await this.userDir(userId);
    if (!dir) return [];
    const files: string[] = [];
    for await (const [name, entry] of dir.entries()) if (entry.kind === 'file') files.push(name);
    return files.sort();
  }

  async deleteFile(userId: string, name: string): Promise<void> {
    const dir = await this.userDir(userId);
    if (dir) await dir.removeEntry(name);
  }
}
