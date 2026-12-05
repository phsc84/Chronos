/** Local settings in IndexedDB, not exchanged (§8.4, §16.6). */
import { USER_ID_PATTERN } from '../domain/model.ts';

export interface Settings {
  userId?: string;
  displayName?: string;
  csvSeparator: ';' | ',';
  csvDecimalSeparator: '.' | ',';
  dailyWarningHours: number;
}

export const DEFAULT_SETTINGS: Settings = { csvSeparator: ';', csvDecimalSeparator: '.', dailyWarningHours: 12 };

const DATABASE = 'chronos';
const STORE = 'settings';
const DISPLAY_NAME_MAX = 200;

/** Used when IndexedDB can't be opened: kept until the window is closed. */
const memory = new Map<string, unknown>();

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB unavailable'));
  });
}

let database: Promise<IDBDatabase | null> | undefined;

function getDatabase(): Promise<IDBDatabase | null> {
  database ??= openDatabase().catch(() => null);
  return database;
}

async function get(key: string): Promise<unknown> {
  const db = await getDatabase();
  if (!db) return memory.get(key);
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
  });
}

/** Writing `undefined` deletes the key. */
async function put(key: string, value: unknown): Promise<void> {
  const db = await getDatabase();
  if (!db) {
    memory.set(key, value);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite');
    if (value === undefined) transaction.objectStore(STORE).delete(key);
    else transaction.objectStore(STORE).put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write aborted'));
  });
}

/** Unknown or invalid values fall back to the defaults (§11). */
export function validateSettings(value: unknown): Settings {
  const { userId, displayName, csvSeparator, csvDecimalSeparator, dailyWarningHours } = (value ?? {}) as Record<
    string,
    unknown
  >;
  const settings: Settings = {
    csvSeparator: csvSeparator === ',' ? ',' : ';',
    csvDecimalSeparator: csvDecimalSeparator === ',' ? ',' : '.',
    dailyWarningHours:
      typeof dailyWarningHours === 'number' && dailyWarningHours >= 1 && dailyWarningHours <= 24
        ? dailyWarningHours
        : DEFAULT_SETTINGS.dailyWarningHours,
  };
  if (typeof userId === 'string' && USER_ID_PATTERN.test(userId)) settings.userId = userId;
  if (typeof displayName === 'string') settings.displayName = displayName.slice(0, DISPLAY_NAME_MAX);
  return settings;
}

export async function loadSettings(): Promise<Settings> {
  return validateSettings(await get('settings'));
}

export async function saveSettings(settings: Settings): Promise<void> {
  await put('settings', { ...settings });
}

/** The stored folder handle, only if it is a directory handle. */
export async function loadDirHandle(): Promise<FileSystemDirectoryHandle | undefined> {
  const handle = (await get('dirHandle')) as { kind?: unknown; queryPermission?: unknown } | undefined;
  return handle?.kind === 'directory' && typeof handle.queryPermission === 'function'
    ? (handle as FileSystemDirectoryHandle)
    : undefined;
}

export async function saveDirHandle(handle: FileSystemDirectoryHandle | undefined): Promise<void> {
  await put('dirHandle', handle);
}

export async function loadDirLabel(): Promise<string | undefined> {
  const label = await get('dirLabel');
  return typeof label === 'string' ? label : undefined;
}

export async function saveDirLabel(label: string | undefined): Promise<void> {
  await put('dirLabel', label);
}
