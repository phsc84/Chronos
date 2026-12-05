/** CSV export for Excel (F9, §16.10). */
import type { Clock, DayLookup, Profile } from '../domain/model.ts';
import { evaluateDay } from '../domain/calculations.ts';
import { intervalMinutes } from '../domain/days.ts';
import { formatDecimalHours, formatDuration, weekdayName } from '../domain/format.ts';
import { dateRange, formatHhMm } from '../domain/time.ts';

export interface CsvOptions {
  separator: string;
  decimalSeparator: string;
}

const MIN_PAIRS = 4;

/** Quoted per RFC 4180 if it contains the separator, `"`, CR or LF. */
export function csvField(value: string, separator: string): string {
  return value.includes(separator) || /["\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** A leading `'` so Excel doesn't run a note as a formula. */
export function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** UTF-8 with BOM, CRLF, one row for every date of the period. */
export function exportCsv(
  profile: Profile,
  lookup: DayLookup,
  from: string,
  to: string,
  clock: Clock,
  options: CsvOptions,
): string {
  const dates = dateRange(from, to);
  const pairs = Math.max(MIN_PAIRS, ...dates.map((date) => lookup(date)?.intervals.length ?? 0));
  const header = ['Date', 'Weekday', 'Code'];
  for (let pair = 1; pair <= pairs; pair += 1) header.push(`In${pair}`, `Out${pair}`);
  header.push('Worked', 'WorkedDecimal', 'Target', 'Overtime', 'OvertimeDecimal', 'Note');
  const rows = [header];
  for (const date of dates) {
    const day = lookup(date);
    const result = evaluateDay(profile, day, date, clock);
    const row = [date, weekdayName(date), day?.code ?? ''];
    for (let pair = 0; pair < pairs; pair += 1) {
      const interval = day?.intervals[pair];
      if (!interval) {
        row.push('', '');
        continue;
      }
      const { start, end } = intervalMinutes(interval, date);
      row.push(formatHhMm(start), end === null ? '' : formatHhMm(end));
    }
    row.push(
      formatDuration(result.worked),
      formatDecimalHours(result.worked, options.decimalSeparator),
      formatDuration(result.target),
      formatDuration(result.overtime),
      formatDecimalHours(result.overtime, options.decimalSeparator),
      neutralizeFormula(day?.note ?? ''),
    );
    rows.push(row);
  }
  const lines = rows.map((row) => row.map((field) => csvField(field, options.separator)).join(options.separator));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function csvFileName(userId: string, from: string, to: string): string {
  return `chronos_${userId}_${from}_${to}.csv`;
}
