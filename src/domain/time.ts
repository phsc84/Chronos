/** Calendar dates, ISO 8601 instants with offset, and durations (§16.3). */
import { MAX_YEAR, MIN_YEAR, MINUTES_PER_DAY, type Clock } from './model.ts';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const HH_MM_PATTERN = /^(-)?(\d{1,3}):([0-5]\d)$/;
const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

export function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function isYear(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= MIN_YEAR && (value as number) <= MAX_YEAR;
}

/** `YYYY-MM-DD`, year 1900–2999, a real Gregorian date. */
export function isDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return isYear(year) && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function parseDate(date: string): { year: number; month: number; day: number } {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error(`Invalid date: ${date}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function formatDate(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

function dayNumber(date: string): number {
  const { year, month, day } = parseDate(date);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

function fromDayNumber(days: number): string {
  const date = new Date(days * MS_PER_DAY);
  return formatDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addDays(date: string, days: number): string {
  return fromDayNumber(dayNumber(date) + days);
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function weekday(date: string): number {
  const day = new Date(dayNumber(date) * MS_PER_DAY).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Monday of the week of `date`. */
export function weekStart(date: string): string {
  return addDays(date, 1 - weekday(date));
}

export function isoWeek(date: string): number {
  const thursday = addDays(date, 4 - weekday(date));
  return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(year: number): number {
  return isLeapYear(year) ? 366 : 365;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

/** All dates from `from` to `to`, inclusive. */
export function dateRange(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

export function localDate(date: Date): string {
  return formatDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function clockAt(date: Date): Clock {
  return { today: localDate(date), now: date.getTime() };
}

/** `YYYY-MM-DDTHH:MM:SS±HH:MM` with the local offset; offset 0 is `+00:00`, never `Z`. */
export function toLocalIso(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function truncateToMinute(date: Date): Date {
  const copy = new Date(date.getTime());
  copy.setSeconds(0, 0);
  return copy;
}

/** The next full minute; an instant exactly on a minute is unchanged. */
export function ceilToMinute(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE);
}

/** The local instant `minutes` after midnight of `date`; 1440 is 00:00 of the next day. */
export function instantAt(date: string, minutes: number): string {
  const { year, month, day } = parseDate(date);
  return toLocalIso(new Date(year, month - 1, day, 0, minutes));
}

export function isInstant(value: unknown): value is string {
  return typeof value === 'string' && INSTANT_PATTERN.test(value) && Number.isFinite(Date.parse(value));
}

/** Local minutes of `instant` on `date`; 1440 for 00:00 of the next day; otherwise `NaN`. */
export function minutesOnDay(instant: string, date: string): number {
  const at = new Date(Date.parse(instant));
  const minutes = at.getHours() * 60 + at.getMinutes();
  const day = localDate(at);
  if (day === date) return minutes;
  return minutes === 0 && day === addDays(date, 1) ? MINUTES_PER_DAY : NaN;
}

export function durationMinutes(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_MINUTE);
}

/** Compares two instants; different offsets of the same instant are equal. */
export function compareInstants(a: string, b: string): number {
  return Date.parse(a) - Date.parse(b);
}

/** `-?H{1,3}:MM` to minutes, otherwise `null`. */
export function parseHhMm(text: string): number | null {
  const match = HH_MM_PATTERN.exec(text.trim());
  if (!match) return null;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] ? -minutes : minutes;
}

/** `HH:MM` with at least two hour digits (files, schedule values, CSV times). */
export function formatHhMm(minutes: number): string {
  const abs = Math.abs(minutes);
  return `${minutes < 0 ? '-' : ''}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  return { from: formatDate(year, month, 1), to: formatDate(year, month, daysInMonth(year, month)) };
}

export function yearRange(year: number): { from: string; to: string } {
  return { from: formatDate(year, 1, 1), to: formatDate(year, 12, 31) };
}
