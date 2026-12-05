/** Reference profile (§14.1), day builder, fixed clock and an in-memory folder for the store tests. */
import type { Clock, DayRecord, Interval, Profile, ReportingTypeCode } from '../src/domain/model.ts';
import { dayRecord, defaultProfile, intervalAt } from '../src/domain/days.ts';
import { instantAt } from '../src/domain/time.ts';
import type { Settings } from '../src/storage/settings.ts';

export const SETTINGS: Settings = { csvSeparator: ';', csvDecimalSeparator: '.', dailyWarningHours: 12 };
export const OPTIONS = { dailyWarningHours: 12 };
export const UPDATED = '2026-11-20T08:00:00+01:00';

/** Daily target 08:24 Monday–Friday at 100 %, birth date 1980-01-01, brackets 25 / 28 / 30. */
export function referenceProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    ...defaultProfile({
      userId: 'peter-parker',
      displayName: 'Peter Parker',
      birthDate: '1980-01-01',
      dailyTarget: '08:24',
      workingDays: [1, 2, 3, 4, 5],
      percentage: 100,
      year: 2026,
      updatedAt: UPDATED,
    }),
    ...overrides,
  };
}

/** `HH:MM-HH:MM`, or `HH:MM-` for an open interval. */
export function interval(date: string, text: string): Interval {
  const [start = '', end = ''] = text.split('-');
  const minutes = (value: string): number => {
    const [hours = 0, mins = 0] = value.split(':').map(Number);
    return hours * 60 + mins;
  };
  return end === ''
    ? intervalAt(date, minutes(start), null)
    : { in: instantAt(date, minutes(start)), out: instantAt(date, minutes(end)) };
}

export function day(
  date: string,
  code: ReportingTypeCode | null,
  times: string[] = [],
  extra: Partial<DayRecord> = {},
): DayRecord {
  return {
    ...dayRecord(
      date,
      code,
      times.map((text) => interval(date, text)),
      '',
      UPDATED,
    ),
    ...extra,
  };
}

/** The GUI tests' clock: Fri 20.11.2026 09:30, Europe/Zurich. */
export function clock(today = '2026-11-20', time = '09:30'): Clock {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return { today, now: Date.parse(instantAt(today, hours * 60 + minutes)) };
}

export function lookupOf(days: DayRecord[]): (date: string) => DayRecord | undefined {
  const byDate = new Map(days.map((item) => [item.date, item]));
  return (date) => byDate.get(date);
}

/** A mutable clock for the application tests. */
export function fakeNow(start = '2026-11-20T09:30:00+01:00'): {
  now: () => Date;
  set(iso: string): void;
  advance(ms: number): void;
} {
  let time = Date.parse(start);
  return {
    now: () => new Date(time),
    set(iso) {
      time = Date.parse(iso);
    },
    advance(ms) {
      time += ms;
    },
  };
}

// --- In-memory File System Access handles -------------------------------------------------------

type Entry = MemoryDirectory | MemoryFile;

export class MemoryFile {
  readonly kind = 'file';
  readonly name: string;
  content: string;
  /** Errors thrown by the next writes, e.g. a file held by OneDrive. */
  failures: DOMException[] = [];
  readError: Error | undefined;

  constructor(name: string, content = '') {
    this.name = name;
    this.content = content;
  }

  getFile(): Promise<File> {
    if (this.readError) return Promise.reject(this.readError);
    return Promise.resolve(new File([this.content], this.name));
  }

  createWritable(): Promise<{ write(text: string): Promise<void>; close(): Promise<void>; abort(): Promise<void> }> {
    const failure = this.failures.shift();
    if (failure) return Promise.reject(failure);
    let buffer = '';
    return Promise.resolve({
      write: (text: string) => {
        buffer += text;
        return Promise.resolve();
      },
      close: () => {
        this.content = buffer;
        return Promise.resolve();
      },
      abort: () => Promise.resolve(),
    });
  }
}

export class MemoryDirectory {
  readonly kind = 'directory';
  readonly name: string;
  readonly children = new Map<string, Entry>();

  constructor(name: string) {
    this.name = name;
  }

  queryPermission(): Promise<PermissionState> {
    return Promise.resolve('granted');
  }

  getFileHandle(name: string, options: { create?: boolean } = {}): Promise<MemoryFile> {
    const entry = this.children.get(name);
    if (entry instanceof MemoryFile) return Promise.resolve(entry);
    if (entry) return Promise.reject(new DOMException(name, 'TypeMismatchError'));
    if (!options.create) return Promise.reject(new DOMException(name, 'NotFoundError'));
    const file = new MemoryFile(name);
    this.children.set(name, file);
    return Promise.resolve(file);
  }

  getDirectoryHandle(name: string, options: { create?: boolean } = {}): Promise<MemoryDirectory> {
    const entry = this.children.get(name);
    if (entry instanceof MemoryDirectory) return Promise.resolve(entry);
    if (entry) return Promise.reject(new DOMException(name, 'TypeMismatchError'));
    if (!options.create) return Promise.reject(new DOMException(name, 'NotFoundError'));
    const dir = new MemoryDirectory(name);
    this.children.set(name, dir);
    return Promise.resolve(dir);
  }

  removeEntry(name: string): Promise<void> {
    if (!this.children.delete(name)) return Promise.reject(new DOMException(name, 'NotFoundError'));
    return Promise.resolve();
  }

  async *entries(): AsyncGenerator<[string, Entry]> {
    for (const entry of [...this.children.entries()]) {
      await Promise.resolve();
      yield entry;
    }
  }

  file(name: string, content: string): MemoryFile {
    const file = new MemoryFile(name, content);
    this.children.set(name, file);
    return file;
  }

  dir(name: string): MemoryDirectory {
    const dir = new MemoryDirectory(name);
    this.children.set(name, dir);
    return dir;
  }

  text(path: string): string | undefined {
    const [head = '', ...rest] = path.split('/');
    const entry = this.children.get(head);
    if (rest.length === 0) return entry instanceof MemoryFile ? entry.content : undefined;
    return entry instanceof MemoryDirectory ? entry.text(rest.join('/')) : undefined;
  }

  get handle(): FileSystemDirectoryHandle {
    return this as unknown as FileSystemDirectoryHandle;
  }
}
