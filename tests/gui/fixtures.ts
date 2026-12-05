/**
 * GUI test fixtures: a fake data folder in place of the File System Access API (kept in
 * localStorage, so it survives a reload), a fake IndexedDB that can store its handles, a fixed
 * clock (Fri 20.11.2026 09:30, Europe/Zurich), and checks that fail a test on any network
 * request, CSP violation or page error.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test as base, expect, type Page } from '@playwright/test';

export { expect };

/** The file under test: the build, or another file such as a reference build. */
export const APP_URL = pathToFileURL(resolve(process.env.CHRONOS_GUI_FILE ?? 'dist/chronos.html')).href;
export const NOW = new Date('2026-11-20T09:30:00+01:00');

/** A folder tree: a string is a file's content, an object a folder. */
export interface Tree {
  [name: string]: string | Tree;
}

export interface FolderOptions {
  /** The folder the picker returns, as the folder "Chronos". */
  tree?: Tree;
  /** What `queryPermission` answers on a later start. */
  permission?: 'granted' | 'prompt' | 'denied';
  /** Remove `showDirectoryPicker` (fallback mode). */
  noPicker?: boolean;
  /** Stored local settings and folder (a later start). */
  remembered?: { settings?: Record<string, unknown>; folder?: string; label?: string };
}

/** Runs in the page before Chronos. */
function installFakes(options: FolderOptions): void {
  const FS_KEY = 'chronos-test-fs';
  const DB_KEY = 'chronos-test-idb';
  type Node = string | { [name: string]: Node };
  if (localStorage.getItem(FS_KEY) === null) {
    localStorage.setItem(FS_KEY, JSON.stringify(options.tree ?? { 'chronos.html': '<!doctype html>' }));
    const db: Record<string, unknown> = {};
    if (options.remembered?.settings) db.settings = options.remembered.settings;
    if (options.remembered?.folder) db.dirHandle = { fakeHandle: options.remembered.folder };
    if (options.remembered?.label) db.dirLabel = options.remembered.label;
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }
  const load = (): Node => JSON.parse(localStorage.getItem(FS_KEY) ?? '{}') as Node;
  const save = (tree: Node): void => localStorage.setItem(FS_KEY, JSON.stringify(tree));
  const lookup = (tree: Node, path: string[]): Node | undefined =>
    path.reduce<Node | undefined>((node, name) => (typeof node === 'object' ? node[name] : undefined), tree);
  const notFound = (name: string): DOMException => new DOMException(`${name} not found`, 'NotFoundError');
  const mismatch = (name: string): DOMException => new DOMException(name, 'TypeMismatchError');
  const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

  class FakeFile {
    readonly kind = 'file';
    readonly path: string[];
    constructor(path: string[]) {
      this.path = path;
    }
    get name(): string {
      return this.path.at(-1) ?? '';
    }
    async getFile(): Promise<File> {
      await tick();
      const node = lookup(load(), this.path);
      if (typeof node !== 'string') throw notFound(this.name);
      return new File([node], this.name);
    }
    async createWritable(): Promise<{
      write(text: string): Promise<void>;
      close(): Promise<void>;
      abort(): Promise<void>;
    }> {
      await tick();
      let buffer = '';
      return {
        write: (text: string) => {
          buffer += text;
          return Promise.resolve();
        },
        close: () => {
          const tree = load();
          const parent = lookup(tree, this.path.slice(0, -1));
          if (typeof parent !== 'object') return Promise.reject(notFound(this.name));
          parent[this.name] = buffer;
          save(tree);
          return Promise.resolve();
        },
        abort: () => Promise.resolve(),
      };
    }
  }

  class FakeDirectory {
    readonly kind = 'directory';
    readonly path: string[];
    constructor(path: string[]) {
      this.path = path;
    }
    get name(): string {
      return this.path.at(-1) ?? 'Chronos';
    }
    private node(tree: Node): { [name: string]: Node } {
      const node = lookup(tree, this.path);
      if (typeof node !== 'object') throw notFound(this.name);
      return node;
    }
    async queryPermission(): Promise<PermissionState> {
      await tick();
      return (
        (localStorage.getItem('chronos-test-permission') as PermissionState | null) ?? options.permission ?? 'granted'
      );
    }
    async requestPermission(): Promise<PermissionState> {
      await tick();
      localStorage.setItem('chronos-test-permission', 'granted');
      return 'granted';
    }
    async getFileHandle(name: string, { create = false } = {}): Promise<FakeFile> {
      await tick();
      const tree = load();
      const node = this.node(tree);
      if (typeof node[name] === 'object') throw mismatch(name);
      if (node[name] === undefined) {
        if (!create) throw notFound(name);
        node[name] = '';
        save(tree);
      }
      return new FakeFile([...this.path, name]);
    }
    async getDirectoryHandle(name: string, { create = false } = {}): Promise<FakeDirectory> {
      await tick();
      const tree = load();
      const node = this.node(tree);
      if (typeof node[name] === 'string') throw mismatch(name);
      if (node[name] === undefined) {
        if (!create) throw notFound(name);
        node[name] = {};
        save(tree);
      }
      return new FakeDirectory([...this.path, name]);
    }
    async removeEntry(name: string): Promise<void> {
      await tick();
      const tree = load();
      const node = this.node(tree);
      if (!(name in node)) throw notFound(name);
      delete node[name];
      save(tree);
    }
    async *entries(): AsyncGenerator<[string, FakeFile | FakeDirectory]> {
      await tick();
      for (const [name, child] of Object.entries(this.node(load()))) {
        yield [
          name,
          typeof child === 'string' ? new FakeFile([...this.path, name]) : new FakeDirectory([...this.path, name]),
        ];
      }
    }
  }

  if (options.noPicker) {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  } else {
    (window as unknown as { showDirectoryPicker: () => Promise<FakeDirectory> }).showDirectoryPicker = async () => {
      await tick();
      return new FakeDirectory([]);
    };
  }

  // A minimal IndexedDB that can store the fake handles (they can't be structured-cloned).
  const readDb = (): Record<string, unknown> =>
    JSON.parse(localStorage.getItem(DB_KEY) ?? '{}') as Record<string, unknown>;
  const toStored = (value: unknown): unknown =>
    value instanceof FakeDirectory ? { fakeHandle: value.path.join('/') } : value;
  const fromStored = (value: unknown): unknown => {
    const marker = (value as { fakeHandle?: string } | undefined)?.fakeHandle;
    return typeof marker === 'string' ? new FakeDirectory(marker === '' ? [] : marker.split('/')) : value;
  };
  const request = <T>(produce: () => T): IDBRequest<T> => {
    const result: { result?: T; onsuccess?: () => void; onerror?: () => void; error: null } = { error: null };
    setTimeout(() => {
      result.result = produce();
      result.onsuccess?.();
    }, 0);
    return result as unknown as IDBRequest<T>;
  };
  const database = {
    transaction() {
      const transaction: {
        oncomplete?: () => void;
        onerror?: () => void;
        onabort?: () => void;
        error: null;
        objectStore(): unknown;
      } = {
        error: null,
        objectStore: () => ({
          get: (key: string) => request(() => fromStored(readDb()[key])),
          put: (value: unknown, key: string) => {
            const db = readDb();
            db[key] = toStored(value);
            localStorage.setItem(DB_KEY, JSON.stringify(db));
            setTimeout(() => transaction.oncomplete?.(), 0);
          },
          delete: (key: string) => {
            const db = readDb();
            delete db[key];
            localStorage.setItem(DB_KEY, JSON.stringify(db));
            setTimeout(() => transaction.oncomplete?.(), 0);
          },
        }),
      };
      return transaction;
    },
  };
  Object.defineProperty(window, 'indexedDB', { value: { open: () => request(() => database) } });

  const violations: string[] = [];
  (window as unknown as { cspViolations: string[] }).cspViolations = violations;
  document.addEventListener('securitypolicyviolation', (event) =>
    violations.push(`${event.violatedDirective}: ${event.blockedURI}`),
  );
}

interface Fixtures {
  /** Opens Chronos with a fake data folder. */
  open: (options?: FolderOptions) => Promise<Page>;
  /** The data folder as the app wrote it. */
  folder: () => Promise<Tree>;
}

export const test = base.extend<Fixtures>({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('request', (request) => {
      if (!/^(file|data|blob):/.test(request.url())) problems.push(`network request: ${request.url()}`);
    });
    page.on('console', (message) => {
      if (message.type() === 'error' && /Content Security Policy/i.test(message.text()))
        problems.push(`CSP: ${message.text()}`);
    });
    await page.clock.setFixedTime(NOW);
    await use(page);
    const violations = await page
      .evaluate(() => (window as unknown as { cspViolations?: string[] }).cspViolations ?? [])
      .catch(() => []);
    expect([...problems, ...violations.map((item) => `CSP: ${item}`)]).toEqual([]);
  },
  open: async ({ page }, use) => {
    await use(async (options = {}) => {
      await page.addInitScript(installFakes, options);
      await page.goto(APP_URL);
      return page;
    });
  },
  folder: async ({ page }, use) => {
    await use(
      async () => JSON.parse((await page.evaluate(() => localStorage.getItem('chronos-test-fs'))) ?? '{}') as Tree,
    );
  },
});

// --- Test data -------------------------------------------------------------------------------------

export const PROFILE = {
  schemaVersion: 1,
  userId: 'peter-parker',
  displayName: 'Peter Parker',
  birthDate: '1980-01-01',
  schedule: [
    { validFrom: '2026-01-01', days: ['08:24', '08:24', '08:24', '08:24', '08:24', null, null], percentage: 100 },
  ],
  vacationEntitlement: [
    { fromAge: 0, days: 25 },
    { fromAge: 40, days: 28 },
    { fromAge: 50, days: 30 },
  ],
  additionalVacation: [],
  years: [{ year: 2026, employmentStart: '2026-01-01', employmentEnd: '2026-12-31' }],
  updatedAt: '2026-11-01T08:00:00+01:00',
};

export function yearFile(year: number, days: object[], userId = 'peter-parker'): string {
  return (
    [{ type: 'header', schemaVersion: 1, userId, year }, ...days].map((line) => JSON.stringify(line)).join('\n') + '\n'
  );
}

export function dayLine(
  date: string,
  code: string | null,
  intervals: [string, string | null][] = [],
  note = '',
): object {
  return {
    type: 'day',
    date,
    code,
    intervals: intervals.map(([start, end]) => ({
      in: `${date}T${start}:00+01:00`,
      out: end === null ? null : `${date}T${end}:00+01:00`,
    })),
    note,
    updatedAt: '2026-11-01T08:00:00+01:00',
  };
}

/** An app folder with chronos-data and one user. */
export function dataFolder(files: Record<string, string> = {}, profile: object = PROFILE): Tree {
  return {
    'chronos.html': '<!doctype html>',
    'chronos-data': {
      'chronos.json': '{"type":"chronos-data","schemaVersion":1,"createdAt":"2026-11-01T08:00:00+01:00"}\n',
      'peter-parker': { 'profile.json': `${JSON.stringify(profile, null, 2)}\n`, ...files },
    },
  };
}

/** A later start that opens the user directly. */
export function remembered(files: Record<string, string> = {}, profile: object = PROFILE): FolderOptions {
  return {
    tree: dataFolder(files, profile),
    remembered: {
      settings: { userId: 'peter-parker', displayName: 'Peter Parker' },
      folder: 'chronos-data',
      label: '…\\Chronos\\chronos-data',
    },
  };
}

export function userFiles(tree: Tree): Tree {
  return ((tree['chronos-data'] as Tree | undefined)?.['peter-parker'] as Tree | undefined) ?? {};
}
