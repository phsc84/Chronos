/** Day records, intervals and the default profile. */
import {
  SCHEMA_VERSION,
  type DayRecord,
  type EmploymentYear,
  type Interval,
  type Profile,
  type ReportingTypeCode,
  type WorkSchedule,
  type YearFile,
} from './model.ts';
import { formatDate, instantAt, minutesOnDay, yearRange } from './time.ts';

export function byDate(a: { date: string }, b: { date: string }): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

/** An employment period over the whole year (D8). */
export function fullYear(year: number): EmploymentYear {
  const { from, to } = yearRange(year);
  return { year, employmentStart: from, employmentEnd: to };
}

export function dayRecord(
  date: string,
  code: ReportingTypeCode | null,
  intervals: Interval[],
  note: string,
  updatedAt: string,
): DayRecord {
  return { type: 'day', date, code, intervals, note, updatedAt };
}

export function emptyYear(userId: string, year: number): YearFile {
  return { header: { type: 'header', schemaVersion: SCHEMA_VERSION, userId, year }, days: [] };
}

/** An interval from local minutes on `date`; `out` `null` is open. */
export function intervalAt(date: string, start: number, end: number | null): Interval {
  return { in: instantAt(date, start), out: end === null ? null : instantAt(date, end) };
}

/** Local minutes of an interval on `date` (`NaN` if it doesn't lie on that day). */
export function intervalMinutes(interval: Interval, date: string): { start: number; end: number | null } {
  return {
    start: minutesOnDay(interval.in, date),
    end: interval.out === null ? null : minutesOnDay(interval.out, date),
  };
}

export function sortIntervals(intervals: readonly Interval[]): Interval[] {
  return [...intervals].sort((a, b) => Date.parse(a.in) - Date.parse(b.in));
}

/** A day without code, intervals and note. */
export function isEmptyDay(day: DayRecord): boolean {
  return day.code === null && day.intervals.length === 0 && !day.note;
}

export function workSchedule(
  validFrom: string,
  dailyTarget: string,
  workingDays: readonly number[] = [1, 2, 3, 4, 5],
  percentage = 100,
): WorkSchedule {
  return {
    validFrom,
    days: [1, 2, 3, 4, 5, 6, 7].map((day) => (workingDays.includes(day) ? dailyTarget : null)),
    percentage,
  };
}

export interface NewProfile {
  userId: string;
  displayName: string;
  birthDate: string;
  dailyTarget: string;
  workingDays: readonly number[];
  percentage: number;
  year: number;
  updatedAt: string;
}

/** The profile of an empty start (F1): one schedule from 1 January, the Excel vacation brackets. */
export function defaultProfile(input: NewProfile): Profile {
  return {
    schemaVersion: SCHEMA_VERSION,
    userId: input.userId,
    displayName: input.displayName,
    birthDate: input.birthDate,
    schedule: [workSchedule(formatDate(input.year, 1, 1), input.dailyTarget, input.workingDays, input.percentage)],
    vacationEntitlement: [
      { fromAge: 0, days: 25 },
      { fromAge: 40, days: 28 },
      { fromAge: 50, days: 30 },
    ],
    additionalVacation: [],
    years: [fullYear(input.year)],
    updatedAt: input.updatedAt,
  };
}
