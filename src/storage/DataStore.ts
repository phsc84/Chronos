/** The storage interface (§8.1) and the change tracking shared by both modes (§16.6). */
import type { Profile, YearFile } from '../domain/model.ts';
import { emptyYear } from '../domain/days.ts';
import {
  PROFILE_FILE,
  YEAR_FILE_PATTERN,
  parseProfile,
  parseYear,
  serializeProfile,
  serializeYear,
  yearFileName,
} from './serialization.ts';

export interface DataStore {
  readonly mode: 'fs-access' | 'fallback';
  /** Name of the data folder, for display. */
  readonly location: string;
  listUsers(): Promise<string[]>;
  readProfile(userId: string): Promise<Profile | null>;
  writeProfile(profile: Profile): Promise<void>;
  listYears(userId: string): Promise<number[]>;
  /** An empty year if the file doesn't exist. */
  readYear(userId: string, year: number): Promise<YearFile>;
  writeYear(file: YearFile): Promise<void>;
  /** All files of the user folder (Share, conflict copies). */
  listFiles(userId: string): Promise<string[]>;
  readText(userId: string, name: string): Promise<string>;
  deleteFile(userId: string, name: string): Promise<void>;
  /** Files changed since last read or written (§5.1). */
  changedFiles(userId: string): Promise<string[]>;
}

/** A write of a file that was changed elsewhere since it was last read or written. */
export class FileChangedError extends Error {
  readonly fileName: string;

  constructor(fileName: string) {
    super(`${fileName} was changed outside this window.`);
    this.name = 'FileChangedError';
    this.fileName = fileName;
  }
}

/**
 * Parsing, writing and change tracking on top of plain text files.
 * Remembers per `userId/name` the text last read or written (`null` = didn't exist)
 * and the files that failed to parse, which are never overwritten.
 */
export abstract class TextStore implements DataStore {
  abstract readonly mode: 'fs-access' | 'fallback';
  abstract readonly location: string;
  private readonly broken = new Set<string>();
  private readonly known = new Map<string, string | null>();

  /** The text of a file, `null` if it doesn't exist. */
  protected abstract read(userId: string, name: string): Promise<string | null>;
  protected abstract write(userId: string, name: string, text: string): Promise<void>;
  abstract listUsers(): Promise<string[]>;
  abstract listFiles(userId: string): Promise<string[]>;
  abstract deleteFile(userId: string, name: string): Promise<void>;

  private parse<T>(userId: string, name: string, text: string, parser: (text: string) => T): T {
    try {
      const value = parser(text);
      this.broken.delete(`${userId}/${name}`);
      return value;
    } catch (error) {
      this.broken.add(`${userId}/${name}`);
      throw error;
    }
  }

  private async tracked(userId: string, name: string): Promise<string | null> {
    const text = await this.read(userId, name);
    this.known.set(`${userId}/${name}`, text);
    return text;
  }

  private async save(userId: string, name: string, text: string): Promise<void> {
    const key = `${userId}/${name}`;
    if (this.broken.has(key)) {
      throw new Error(`${name} couldn't be read completely and is not overwritten. Fix or remove the file first.`);
    }
    if ((await this.read(userId, name)) !== (this.known.get(key) ?? null)) throw new FileChangedError(name);
    await this.write(userId, name, text);
    this.known.set(key, text);
  }

  async changedFiles(userId: string): Promise<string[]> {
    const changed: string[] = [];
    for (const name of await this.listFiles(userId)) {
      if (name !== PROFILE_FILE && !YEAR_FILE_PATTERN.test(name)) continue;
      const text = await this.read(userId, name).catch(() => undefined);
      if (text !== undefined && text !== (this.known.get(`${userId}/${name}`) ?? null)) changed.push(name);
    }
    return changed;
  }

  async readProfile(userId: string): Promise<Profile | null> {
    const text = await this.tracked(userId, PROFILE_FILE);
    return text === null ? null : this.parse(userId, PROFILE_FILE, text, (content) => parseProfile(content));
  }

  writeProfile(profile: Profile): Promise<void> {
    return this.save(profile.userId, PROFILE_FILE, serializeProfile(profile));
  }

  async listYears(userId: string): Promise<number[]> {
    return (await this.listFiles(userId))
      .flatMap((name) => YEAR_FILE_PATTERN.exec(name)?.[1] ?? [])
      .map(Number)
      .sort((a, b) => a - b);
  }

  async readYear(userId: string, year: number): Promise<YearFile> {
    const name = yearFileName(year);
    const text = await this.tracked(userId, name);
    return text === null
      ? emptyYear(userId, year)
      : this.parse(userId, name, text, (content) => parseYear(content, name, { userId, year }));
  }

  writeYear(file: YearFile): Promise<void> {
    return this.save(file.header.userId, yearFileName(file.header.year), serializeYear(file));
  }

  async readText(userId: string, name: string): Promise<string> {
    const text = await this.read(userId, name);
    if (text === null) throw new Error(`${name} not found`);
    return text;
  }
}
