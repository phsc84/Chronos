/** Fallback mode (§8.3): files loaded with a file picker, changes downloaded on request. */
import { TextStore } from './DataStore.ts';
import { isDataFileName, stripBom } from './serialization.ts';

export interface LoadedFile {
  name: string;
  text: string;
}

interface StoredFile extends LoadedFile {
  dirty: boolean;
}

export class FallbackStore extends TextStore {
  readonly mode = 'fallback' as const;
  readonly location = 'loaded files';
  private readonly users = new Map<string, Map<string, StoredFile>>();
  private readonly listeners = new Set<() => void>();
  private readonly download: (name: string, text: string) => void;

  constructor(download: (name: string, text: string) => void) {
    super();
    this.download = download;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private files(userId: string): Map<string, StoredFile> {
    let files = this.users.get(userId);
    if (!files) {
      files = new Map();
      this.users.set(userId, files);
    }
    return files;
  }

  /** Loads all files or none; returns the user IDs found. */
  load(files: readonly LoadedFile[]): string[] {
    const data = files.filter((file) => isDataFileName(file.name));
    if (data.length === 0) {
      throw new Error('No Chronos files selected. Select profile.json and the YYYY.jsonl files of your folder.');
    }
    const owned = data.map((file) => {
      const text = stripBom(file.text);
      let userId: unknown;
      try {
        const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
        userId = (JSON.parse(file.name.endsWith('.jsonl') ? firstLine : text) as { userId?: unknown }).userId;
      } catch {
        userId = undefined;
      }
      if (typeof userId !== 'string') throw new Error(`${file.name}: no user ID found`);
      return { file, userId };
    });
    for (const { file, userId } of owned) {
      this.files(userId).set(file.name, { name: file.name, text: file.text, dirty: false });
    }
    this.notify();
    return [...new Set(owned.map((item) => item.userId))];
  }

  protected read(userId: string, name: string): Promise<string | null> {
    return Promise.resolve(this.users.get(userId)?.get(name)?.text ?? null);
  }

  protected write(userId: string, name: string, text: string): Promise<void> {
    this.files(userId).set(name, { name, text, dirty: true });
    this.notify();
    return Promise.resolve();
  }

  dirtyFiles(): { userId: string; name: string }[] {
    const dirty: { userId: string; name: string }[] = [];
    for (const [userId, files] of this.users) {
      for (const file of files.values()) if (file.dirty) dirty.push({ userId, name: file.name });
    }
    return dirty;
  }

  /** Downloads every changed file and clears the marks. */
  downloadChanged(): void {
    for (const files of this.users.values()) {
      for (const file of files.values()) {
        if (file.dirty) {
          this.download(file.name, file.text);
          file.dirty = false;
        }
      }
    }
    this.notify();
  }

  listUsers(): Promise<string[]> {
    return Promise.resolve([...this.users.keys()].sort());
  }

  listFiles(userId: string): Promise<string[]> {
    return Promise.resolve([...(this.users.get(userId)?.keys() ?? [])].sort());
  }

  deleteFile(userId: string, name: string): Promise<void> {
    this.users.get(userId)?.delete(name);
    this.notify();
    return Promise.resolve();
  }
}
