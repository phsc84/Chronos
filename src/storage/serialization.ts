/** Parsing and writing of the data files (§6, §16.6). */
import { MAX_FILE_SIZE, type DayRecord, type Profile, type YearFile, type YearHeader } from '../domain/model.ts';
import { byDate, sortIntervals } from '../domain/days.ts';
import { errorMessage } from '../domain/format.ts';
import { dayRecordProblems, headerProblems, validateProfile } from '../domain/validation.ts';

export interface FileProblem {
  /** 1-based physical line. */
  line?: number;
  message: string;
}

export function formatProblem(problem: FileProblem): string {
  return problem.line ? `line ${problem.line}: ${problem.message}` : problem.message;
}

/** A data file that couldn't be parsed completely. */
export class DataFileError extends Error {
  readonly fileName: string;
  readonly problems: FileProblem[];

  constructor(fileName: string, problems: FileProblem[]) {
    super(`${fileName}: ${problems.map(formatProblem).join('; ')}`);
    this.name = 'DataFileError';
    this.fileName = fileName;
    this.problems = problems;
  }
}

export const MAX_FILE_SIZE_TEXT = `${MAX_FILE_SIZE / 1024 / 1024} MB`;
export const YEAR_FILE_PATTERN = /^(\d{4})\.jsonl$/;
export const PROFILE_FILE = 'profile.json';
export const CONFLICT_COPY_PATTERN = /^(?:\d{4}-.+\.jsonl|profile-.+\.json)$/;

/** `profile.json`, `YYYY.jsonl` or a OneDrive conflict copy of them. */
export function isDataFileName(name: string): boolean {
  return name === PROFILE_FILE || YEAR_FILE_PATTERN.test(name) || CONFLICT_COPY_PATTERN.test(name);
}

export function yearFileName(year: number): string {
  return `${year}.jsonl`;
}

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function parseJson(text: string, fileName: string, line?: number): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new DataFileError(fileName, [
      { ...(line ? { line } : {}), message: `invalid JSON (${errorMessage(error)})` },
    ]);
  }
}

export function parseProfile(text: string, fileName = PROFILE_FILE): Profile {
  const value = parseJson(stripBom(text), fileName);
  const problems = validateProfile(value);
  if (problems.length > 0)
    throw new DataFileError(
      fileName,
      problems.map((message) => ({ message })),
    );
  return value as Profile;
}

export function serializeProfile(profile: Profile): string {
  return `${JSON.stringify(profile, null, 2)}\n`;
}

export interface YearExpectation {
  userId?: string;
  year?: number;
}

/**
 * Reads a year file line by line. Invalid JSON before the header or an invalid header
 * stops parsing; errors in later lines are collected; any problem rejects the file.
 */
export function parseYear(text: string, fileName: string, expected: YearExpectation = {}): YearFile {
  const lines = stripBom(text).split(/\r?\n/);
  const problems: FileProblem[] = [];
  let header: YearHeader | undefined;
  const days: DayRecord[] = [];
  const dates = new Set<string>();
  for (const [index, content] of lines.entries()) {
    if (content.trim() === '') continue;
    const line = index + 1;
    let value: unknown;
    try {
      value = parseJson(content, fileName, line);
    } catch (error) {
      problems.push(...(error as DataFileError).problems);
      if (!header) break;
      continue;
    }
    if (!header) {
      const headerIssues = headerProblems(value);
      if (headerIssues.length > 0) {
        problems.push(...headerIssues.map((message) => ({ line, message })));
        break;
      }
      header = value as YearHeader;
      if (expected.userId !== undefined && header.userId !== expected.userId) {
        problems.push({ line, message: `belongs to user “${header.userId}”, expected “${expected.userId}”` });
      }
      if (expected.year !== undefined && header.year !== expected.year) {
        problems.push({ line, message: `contains year ${header.year}, expected ${expected.year}` });
      }
      continue;
    }
    const dayIssues = dayRecordProblems(value, header.year);
    if (dayIssues.length > 0) {
      problems.push(...dayIssues.map((message) => ({ line, message })));
      continue;
    }
    const day = value as DayRecord;
    if (dates.has(day.date)) problems.push({ line, message: `${day.date} appears twice` });
    dates.add(day.date);
    days.push(day);
  }
  if (!header && problems.length === 0) problems.push({ message: 'the file is empty (header missing)' });
  if (problems.length > 0 || !header) throw new DataFileError(fileName, problems);
  days.sort(byDate);
  return { header, days };
}

/** The header, then the days sorted by date with their intervals sorted, one compact object per line. */
export function serializeYear(file: YearFile): string {
  const days = [...file.days].sort(byDate);
  const lines = [file.header, ...days.map((day) => ({ ...day, intervals: sortIntervals(day.intervals) }))];
  return `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
}
