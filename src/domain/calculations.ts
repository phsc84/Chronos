/** Worked time, target and overtime (§7.1–7.4, §16.4). */
import type {
  Clock,
  DayLookup,
  DayRecord,
  DayResult,
  Profile,
  ReportingTypeCode,
  WorkSchedule,
  YearResults,
} from './model.ts';
import { reportingType } from './reportingTypes.ts';
import { dateRange, daysBetween, durationMinutes, parseHhMm, weekday, yearOf, yearRange } from './time.ts';
import { fullYear } from './days.ts';

const MS_PER_MINUTE = 60_000;

/** The schedule entry with the greatest `validFrom` ≤ `date`. */
export function scheduleOn(profile: Profile, date: string): WorkSchedule | undefined {
  let found: WorkSchedule | undefined;
  for (const entry of profile.schedule) {
    if (entry.validFrom <= date && (!found || entry.validFrom > found.validFrom)) found = entry;
  }
  return found;
}

/** The daily target of `schedule` on the weekday of `date`, in minutes. */
export function scheduleTarget(schedule: WorkSchedule | undefined, date: string): number {
  const value = schedule?.days[weekday(date) - 1];
  return value ? (parseHhMm(value) ?? 0) : 0;
}

export function dailyTarget(profile: Profile, date: string): number {
  return scheduleTarget(scheduleOn(profile, date), date);
}

/** Sum of the daily targets of a week, in minutes. */
export function weekTarget(schedule: WorkSchedule): number {
  return schedule.days.reduce((sum, value) => sum + (value ? (parseHhMm(value) ?? 0) : 0), 0);
}

/** A vacation day at 100 %, in minutes, not rounded (e.g. 42:00 / 5 = 8:24). */
export function fullDay(schedule: WorkSchedule): number {
  return weekTarget(schedule) / (schedule.percentage / 100) / 5;
}

/** The earliest `validFrom`; days before it can't be reported. */
export function firstValidFrom(profile: Profile): string | undefined {
  return profile.schedule.reduce<string | undefined>(
    (first, entry) => (!first || entry.validFrom < first ? entry.validFrom : first),
    undefined,
  );
}

/** The employment period of a year; the full year if the profile has none. */
export function employmentPeriod(profile: Profile, year: number): { start: string; end: string } {
  const entry = profile.years.find((item) => item.year === year) ?? fullYear(year);
  return { start: entry.employmentStart, end: entry.employmentEnd };
}

export function isEmployed(profile: Profile, date: string): boolean {
  const { start, end } = employmentPeriod(profile, yearOf(date));
  return date >= start && date <= end;
}

export function isWorkingDay(profile: Profile, date: string): boolean {
  return dailyTarget(profile, date) > 0;
}

function intervalTotals(day: DayRecord, clock: Clock): { minutes: number; running: boolean; missingCheckout: boolean } {
  let minutes = 0;
  let running = false;
  let missingCheckout = false;
  for (const interval of day.intervals) {
    if (interval.out !== null) {
      minutes += durationMinutes(interval.in, interval.out);
    } else if (day.date === clock.today) {
      running = true;
      minutes += Math.max(0, Math.floor((clock.now - Date.parse(interval.in)) / MS_PER_MINUTE));
    } else if (day.date < clock.today) {
      missingCheckout = true;
    }
  }
  return { minutes, running, missingCheckout };
}

/** Evaluates one day (§7.1–7.3, §7.5 for the vacation days). */
export function evaluateDay(profile: Profile, day: DayRecord | undefined, date: string, clock: Clock): DayResult {
  const code: ReportingTypeCode | null = day?.code ?? null;
  const schedule = scheduleOn(profile, date);
  const target = scheduleTarget(schedule, date);
  const workingDay = target > 0;
  const employed = isEmployed(profile, date);
  const targetDay = employed && workingDay && code !== 'p';
  const type = code ? reportingType(code) : undefined;
  const totals = day ? intervalTotals(day, clock) : { minutes: 0, running: false, missingCheckout: false };
  const dayTarget = code !== null && targetDay ? target : 0;
  const credit = type && targetDay ? Math.round(type.credit * target) : 0;
  const worked = employed && code !== null ? totals.minutes + credit : 0;
  return {
    date,
    code,
    targetDay,
    workingDay,
    employed,
    target: dayTarget,
    worked,
    overtime: worked - dayTarget,
    vacationDays:
      type && targetDay && schedule ? Math.round((type.vacationDays * target * 100) / fullDay(schedule)) / 100 : 0,
    missingCheckout: totals.missingCheckout,
    running: totals.running,
  };
}

/** Worked time in seconds for the live counter: the open interval counts its elapsed whole seconds. */
export function workedSeconds(profile: Profile, day: DayRecord | undefined, date: string, clock: Clock): number {
  const result = evaluateDay(profile, day, date, clock);
  const open =
    result.running && result.employed && result.code !== null
      ? day?.intervals.find((interval) => interval.out === null)
      : undefined;
  if (!open) return result.worked * 60;
  const elapsed = Math.max(0, clock.now - Date.parse(open.in));
  return (result.worked - Math.floor(elapsed / MS_PER_MINUTE)) * 60 + Math.floor(elapsed / 1000);
}

export function evaluateRange(
  profile: Profile,
  lookup: DayLookup,
  from: string,
  to: string,
  clock: Clock,
): DayResult[] {
  return dateRange(from, to).map((date) => evaluateDay(profile, lookup(date), date, clock));
}

/** Results per year, computed once per year. */
export function yearResults(profile: Profile, lookup: DayLookup, clock: Clock): YearResults {
  const cache = new Map<number, DayResult[]>();
  return (year) => {
    let results = cache.get(year);
    if (!results) {
      const { from, to } = yearRange(year);
      results = evaluateRange(profile, lookup, from, to, clock);
      cache.set(year, results);
    }
    return results;
  };
}

/** The result of `date` in a list of the results of its year. */
export function resultOn(results: DayResult[], date: string): DayResult | undefined {
  return results[daysBetween(`${yearOf(date)}-01-01`, date)];
}

export interface Totals {
  target: number;
  worked: number;
  overtime: number;
}

export function totals(results: Iterable<DayResult>): Totals {
  const sum: Totals = { target: 0, worked: 0, overtime: 0 };
  for (const result of results) {
    sum.target += result.target;
    sum.worked += result.worked;
    sum.overtime += result.overtime;
  }
  return sum;
}

/** `openingBalance.overtime` in the year of `asOf`, otherwise 0. */
export function openingOvertime(profile: Profile, year: number): number {
  const opening = profile.openingBalance;
  if (!opening || yearOf(opening.asOf) !== year) return 0;
  return parseHhMm(opening.overtime) ?? 0;
}

/** Overtime balance of the year of `date` up to and including `date`. */
export function balanceUntil(profile: Profile, results: YearResults, date: string): number {
  const year = yearOf(date);
  return totals(results(year).filter((result) => result.date <= date)).overtime + openingOvertime(profile, year);
}

export function yearTotals(profile: Profile, results: YearResults, year: number): Totals & { balance: number } {
  const sum = totals(results(year));
  return { ...sum, balance: sum.overtime + openingOvertime(profile, year) };
}

/** Number of days per reporting type. */
export function codeCounts(results: Iterable<DayResult>): Map<ReportingTypeCode, number> {
  const counts = new Map<ReportingTypeCode, number>();
  for (const result of results) {
    if (result.code) counts.set(result.code, (counts.get(result.code) ?? 0) + 1);
  }
  return counts;
}
