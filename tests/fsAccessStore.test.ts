import { describe, expect, it } from 'vitest';
import {
  containsApp,
  createDataRoot,
  findDataRoot,
  FsAccessStore,
  isNotFound,
  writeWithRetry,
} from '../src/storage/fsAccessStore.ts';
import { FileChangedError } from '../src/storage/DataStore.ts';
import { FallbackStore } from '../src/storage/fallbackStore.ts';
import { serializeProfile } from '../src/storage/serialization.ts';
import { emptyYear } from '../src/domain/days.ts';
import { day, MemoryDirectory, referenceProfile } from './helpers.ts';

const CREATED = '2026-11-20T08:45:00+01:00';

function appFolder(): MemoryDirectory {
  const folder = new MemoryDirectory('Chronos');
  folder.file('chronos.html', '<!doctype html>');
  return folder;
}

describe('data root (§5)', () => {
  it('accepts only a folder with chronos*.html', async () => {
    expect(await containsApp(appFolder().handle)).toBe(true);
    const other = new MemoryDirectory('Other');
    other.file('notes.txt', '');
    other.dir('Chronos.HTML');
    expect(await containsApp(other.handle)).toBe(false);
    other.file('CHRONOS-1.0.HTM', '');
    expect(await containsApp(other.handle)).toBe(true);
  });

  it('creates chronos-data with the marker file', async () => {
    const folder = appFolder();
    expect(await findDataRoot(folder.handle)).toEqual({ kind: 'absent' });
    const root = await createDataRoot(folder.handle, CREATED);
    expect(root.name).toBe('chronos-data');
    expect(folder.text('chronos-data/chronos.json')).toBe(
      '{"type":"chronos-data","schemaVersion":1,"createdAt":"2026-11-20T08:45:00+01:00"}\n',
    );
    expect(await findDataRoot(folder.handle)).toMatchObject({ kind: 'root' });
  });

  it('never uses a chronos-data folder without the marker, but reuses a failed creation', async () => {
    const folder = appFolder();
    const data = folder.dir('chronos-data');
    data.file('chronos.json', '');
    data.file('chronos.json.crswap', 'x');
    expect(await findDataRoot(folder.handle)).toEqual({ kind: 'absent' });
    data.file('other.txt', 'x');
    await expect(findDataRoot(folder.handle)).rejects.toThrow('chronos.json: invalid JSON');
    data.children.delete('chronos.json');
    expect(await findDataRoot(folder.handle)).toEqual({ kind: 'unmarked' });
    data.children.clear();
    data.dir('peter-parker');
    expect(await findDataRoot(folder.handle)).toEqual({ kind: 'unmarked' });
  });

  it('rejects a foreign or newer marker', async () => {
    const folder = appFolder();
    const data = folder.dir('chronos-data');
    data.file('chronos.json', '{"type":"other"}');
    await expect(findDataRoot(folder.handle)).rejects.toThrow('chronos.json: not a Chronos marker file');
    data.file('chronos.json', '{"type":"chronos-data","schemaVersion":2}');
    await expect(findDataRoot(folder.handle)).rejects.toThrow('newer than this version');
  });

  it('names the folder and the reason if the creation fails', async () => {
    const folder = appFolder();
    folder.getDirectoryHandle = () => Promise.reject(new DOMException('Access denied', 'NotAllowedError'));
    await expect(createDataRoot(folder.handle, CREATED)).rejects.toThrow(
      'Chronos couldn’t create “chronos-data” with chronos.json in “Chronos”: Access denied (NotAllowedError). Check that you may create and change files in this folder, then select it again.',
    );
  });
});

describe('FsAccessStore', () => {
  const setup = (): { root: MemoryDirectory; store: FsAccessStore } => {
    const root = new MemoryDirectory('chronos-data');
    root.file('chronos.json', '{}');
    return { root, store: new FsAccessStore(root.handle, '…\\Chronos\\chronos-data') };
  };

  it('writes and reads profiles and years, creating the user folder', async () => {
    const { root, store } = setup();
    expect(store.location).toBe('…\\Chronos\\chronos-data');
    expect(new FsAccessStore(root.handle).location).toBe('chronos-data');
    expect(await store.readProfile('peter-parker')).toBeNull();
    await store.writeProfile(referenceProfile());
    expect(root.text('peter-parker/profile.json')).toBe(serializeProfile(referenceProfile()));
    const year = { ...emptyYear('peter-parker', 2026), days: [day('2026-11-19', 'v')] };
    await store.writeYear(year);
    expect(await store.readYear('peter-parker', 2026)).toEqual(year);
    expect(await store.readYear('peter-parker', 2025)).toEqual(emptyYear('peter-parker', 2025));
    root.dir('Not A User');
    root.dir('ab');
    expect(await store.listUsers()).toEqual(['ab', 'peter-parker']);
    expect(await store.listYears('peter-parker')).toEqual([2026]);
    expect(await store.listFiles('peter-parker')).toEqual(['2026.jsonl', 'profile.json']);
    expect(await store.listFiles('nobody')).toEqual([]);
    expect(await store.readText('peter-parker', '2026.jsonl')).toContain('"header"');
    await expect(store.readText('peter-parker', 'x.json')).rejects.toThrow('x.json not found');
    await store.deleteFile('peter-parker', '2026.jsonl');
    await store.deleteFile('nobody', 'x');
    expect(await store.listYears('peter-parker')).toEqual([]);
  });

  it('refuses to overwrite a file changed elsewhere or one that failed to parse', async () => {
    const { root, store } = setup();
    await store.writeProfile(referenceProfile());
    expect(await store.changedFiles('peter-parker')).toEqual([]);
    const user = await root.getDirectoryHandle('peter-parker');
    user.file('profile.json', serializeProfile({ ...referenceProfile(), displayName: 'Other' }));
    user.file('notes.txt', 'ignored');
    expect(await store.changedFiles('peter-parker')).toEqual(['profile.json']);
    await expect(store.writeProfile(referenceProfile())).rejects.toBeInstanceOf(FileChangedError);
    user.file('2026.jsonl', '{broken');
    await expect(store.readYear('peter-parker', 2026)).rejects.toThrow('2026.jsonl: line 1: invalid JSON');
    await expect(store.writeYear(emptyYear('peter-parker', 2026))).rejects.toThrow(
      "2026.jsonl couldn't be read completely and is not overwritten. Fix or remove the file first.",
    );
    user.file('2026.jsonl', '{"type":"header","schemaVersion":1,"userId":"peter-parker","year":2026}\n');
    expect((await store.readYear('peter-parker', 2026)).days).toEqual([]);
    await store.writeYear(emptyYear('peter-parker', 2026));
  });

  it('reports read errors (§16.6)', async () => {
    const { root, store } = setup();
    const user = root.dir('peter-parker');
    user.file('profile.json', 'x').readError = new DOMException('denied', 'NotAllowedError');
    await expect(store.readProfile('peter-parker')).rejects.toThrow(
      'No permission to read profile.json. Reload Chronos and allow access to the folder.',
    );
    user.file('profile.json', 'x').readError = new DOMException('offline', 'NotReadableError');
    await expect(store.readProfile('peter-parker')).rejects.toThrow(
      'File not available offline: profile.json. Set the Chronos folder to “Always keep on this device”.',
    );
    user.file('2026.jsonl', 'x'.repeat(10 * 1024 * 1024 + 1));
    await expect(store.readYear('peter-parker', 2026)).rejects.toThrow('2026.jsonl: the file is larger than 10 MB');
    expect(await store.changedFiles('peter-parker')).toEqual([]);
  });

  it('retries a write while the file is held by another process', async () => {
    const dir = new MemoryDirectory('peter-parker');
    const file = dir.file('2026.jsonl', 'old');
    file.failures = [
      new DOMException('busy', 'NoModificationAllowedError'),
      new DOMException('busy', 'InvalidStateError'),
    ];
    await writeWithRetry(dir.handle, '2026.jsonl', 'new', [1, 1, 1]);
    expect(file.content).toBe('new');
    file.failures = Array.from({ length: 4 }, () => new DOMException('busy', 'InvalidStateError'));
    await expect(writeWithRetry(dir.handle, '2026.jsonl', 'newer', [1, 1, 1])).rejects.toThrow('busy');
    file.failures = [new DOMException('quota', 'QuotaExceededError')];
    await expect(writeWithRetry(dir.handle, '2026.jsonl', 'newer', [1, 1, 1])).rejects.toThrow('quota');
    expect(file.content).toBe('new');
  });

  it('knows "doesn\'t exist"', () => {
    expect(isNotFound(new DOMException('', 'NotFoundError'))).toBe(true);
    expect(isNotFound(new DOMException('', 'TypeMismatchError'))).toBe(true);
    expect(isNotFound(new Error('NotFoundError'))).toBe(false);
  });
});

describe('FallbackStore (§8.3)', () => {
  it('loads files per user and downloads the changed ones', async () => {
    const downloads: string[] = [];
    const store = new FallbackStore((name) => downloads.push(name));
    let changes = 0;
    const stop = store.onChange(() => (changes += 1));
    expect(() => store.load([{ name: 'notes.txt', text: '' }])).toThrow(
      'No Chronos files selected. Select profile.json and the YYYY.jsonl files of your folder.',
    );
    expect(() => store.load([{ name: '2026.jsonl', text: '{}' }])).toThrow('2026.jsonl: no user ID found');
    expect(() => store.load([{ name: 'profile.json', text: 'nope' }])).toThrow('profile.json: no user ID found');
    const users = store.load([
      { name: 'profile.json', text: serializeProfile(referenceProfile()) },
      { name: '2026.jsonl', text: '{"type":"header","schemaVersion":1,"userId":"peter-parker","year":2026}\n' },
      { name: 'notes.txt', text: '' },
    ]);
    expect(users).toEqual(['peter-parker']);
    expect(await store.listUsers()).toEqual(['peter-parker']);
    expect(await store.listFiles('peter-parker')).toEqual(['2026.jsonl', 'profile.json']);
    expect(await store.readProfile('peter-parker')).toEqual(referenceProfile());
    expect(store.dirtyFiles()).toEqual([]);
    await store.readYear('peter-parker', 2026);
    await store.writeYear({ ...emptyYear('peter-parker', 2026), days: [day('2026-11-19', 'v')] });
    expect(store.dirtyFiles()).toEqual([{ userId: 'peter-parker', name: '2026.jsonl' }]);
    store.downloadChanged();
    expect(downloads).toEqual(['2026.jsonl']);
    expect(store.dirtyFiles()).toEqual([]);
    await store.deleteFile('peter-parker', '2026.jsonl');
    expect(await store.listFiles('nobody')).toEqual([]);
    expect(changes).toBe(4);
    stop();
    expect(store.location).toBe('loaded files');
  });
});
