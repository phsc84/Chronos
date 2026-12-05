/** Vacation entitlement, carryover and balance (§7.5). */
import type { Clock, Profile, VacationYear, YearResults } from './model.ts';
import { scheduleOn } from './calculations.ts';
import { dateRange, daysInYear, yearOf } from './time.ts';

/** Nearest half day. */
export function roundHalf(value: number): number {
  return Math.floor(value * 2 + 0.5) / 2;
}

/** The age reached in `year`, as in Excel. */
export function ageIn(profile: Profile, year: number): number {
  return year - yearOf(profile.birthDate);
}

/** Full-time days of the bracket with the highest `fromAge` ≤ age, or 0. */
export function baseEntitlement(profile: Profile, year: number): number {
  const age = ageIn(profile, year);
  let days = 0;
  let from = -Infinity;
  for (const bracket of profile.vacationEntitlement) {
    if (bracket.fromAge <= age && bracket.fromAge > from) {
      from = bracket.fromAge;
      days = bracket.days;
    }
  }
  return days;
}

export function additionalDays(profile: Profile, year: number): number {
  return (profile.additionalVacation ?? [])
    .filter((entry) => entry.year === year)
    .reduce((sum, entry) => sum + entry.days, 0);
}

/** Entitlement of a year; 0 without an employment period. */
export function entitlement(profile: Profile, year: number): number {
  const period = profile.years.find((entry) => entry.year === year);
  if (!period) return 0;
  let employed = 0;
  for (const date of dateRange(period.employmentStart, period.employmentEnd)) {
    employed += (scheduleOn(profile, date)?.percentage ?? 0) / 100;
  }
  return roundHalf((employed / daysInYear(year)) * baseEntitlement(profile, year) + additionalDays(profile, year));
}

/** The smallest year of the profile ≥ the year of `openingBalance.asOf`. */
export function openingYear(profile: Profile): number | undefined {
  const asOf = profile.openingBalance?.asOf;
  if (!asOf) return undefined;
  const years = profile.years.map((entry) => entry.year).filter((year) => year >= yearOf(asOf));
  return years.length ? Math.min(...years) : undefined;
}

/** Vacation of every year in `profile.years` up to `until`, with carryover. */
export function vacationYears(profile: Profile, results: YearResults, clock: Clock, until = Infinity): VacationYear[] {
  const years = profile.years
    .map((entry) => entry.year)
    .filter((year) => year <= until)
    .sort((a, b) => a - b);
  const list: VacationYear[] = [];
  const balances = new Map<number, number>();
  const opening = openingYear(profile);
  for (const year of years) {
    const carryover = year === opening ? (profile.openingBalance?.vacationDays ?? 0) : (balances.get(year - 1) ?? 0);
    let taken = 0;
    let planned = 0;
    for (const result of results(year)) {
      if (result.vacationDays === 0) continue;
      if (result.date > clock.today) planned += result.vacationDays;
      else taken += result.vacationDays;
    }
    const yearEntitlement = entitlement(profile, year);
    const booked = taken + planned;
    const balance = yearEntitlement + carryover - booked;
    balances.set(year, balance);
    list.push({ year, entitlement: yearEntitlement, carryover, booked, taken, planned, balance });
  }
  return list;
}

export function vacationYear(
  profile: Profile,
  results: YearResults,
  year: number,
  clock: Clock,
): VacationYear | undefined {
  return vacationYears(profile, results, clock, year).find((entry) => entry.year === year);
}
