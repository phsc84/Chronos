/** Display formats (F8, §16.3). */
import { parseDate, parseHhMm, pad, weekday } from './time.ts';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `[-|+]H:MM`, hours unpadded; `+` only if `signed` and > 0. */
export function formatDuration(minutes: number, signed = false): string {
  const abs = Math.abs(minutes);
  const sign = minutes < 0 ? '-' : signed && minutes > 0 ? '+' : '';
  return `${sign}${Math.floor(abs / 60)}:${pad(abs % 60)}`;
}

/** `[-]H:MM:SS` from seconds. */
export function formatClock(seconds: number): string {
  const abs = Math.abs(seconds);
  return `${seconds < 0 ? '-' : ''}${Math.floor(abs / 3600)}:${pad(Math.floor(abs / 60) % 60)}:${pad(abs % 60)}`;
}

/** Decimal hours with one decimal place, never `-0.0`. */
export function formatDecimalHours(minutes: number, separator = '.', signed = false): string {
  const tenths = Math.round(Math.abs(minutes) / 6);
  const text = (tenths / 10).toFixed(1);
  const sign = tenths === 0 ? '' : minutes < 0 ? '-' : signed ? '+' : '';
  return `${sign}${text}`.replace('.', separator);
}

export function formatDays(days: number): string {
  return days.toFixed(1);
}

/** `1 word` or `n words`. */
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function weekdayName(date: string): string {
  return WEEKDAYS[weekday(date) - 1] ?? '';
}

/** Neighbouring weekdays with the same target grouped: `Mon–Tue 8:24, Wed 4:12`. */
export function formatScheduleDays(days: readonly (string | null)[]): string {
  const groups: string[] = [];
  let start = 0;
  for (let index = 1; index <= days.length; index += 1) {
    if (index < days.length && days[index] === days[start]) continue;
    const value = days[start];
    if (value) {
      const range = index - 1 > start ? `–${WEEKDAYS[index - 1] ?? ''}` : '';
      groups.push(`${WEEKDAYS[start] ?? ''}${range} ${formatDuration(parseHhMm(value) ?? 0)}`);
    }
    start = index;
  }
  return groups.join(', ');
}

/** `Ddd, DD.MM.YYYY`. */
export function formatDateLong(date: string): string {
  return `${weekdayName(date)}, ${formatDateShort(date)}`;
}

/** `DD.MM.YYYY`. */
export function formatDateShort(date: string): string {
  const { year, month, day } = parseDate(date);
  return `${pad(day)}.${pad(month)}.${year}`;
}
