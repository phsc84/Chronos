import { describe, expect, it } from 'vitest';
import {
  balanceUntil,
  codeCounts,
  dailyTarget,
  employmentPeriod,
  evaluateDay,
  evaluateRange,
  firstValidFrom,
  fullDay,
  openingOvertime,
  resultOn,
  scheduleOn,
  totals,
  workedSeconds,
  yearResults,
  yearTotals,
} from '../src/domain/calculations.ts';
import { workSchedule } from '../src/domain/days.ts';
import { formatDuration } from '../src/domain/format.ts';
import type { DayRecord, Profile } from '../src/domain/model.ts';
import { clock, day, lookupOf, referenceProfile } from './helpers.ts';

const profile = referenceProfile();
const at = clock('2026-12-31', '12:00');

function figures(record: DayRecord, subject: Profile = profile): string[] {
  const result = evaluateDay(subject, record, record.date, at);
  return [
    formatDuration(result.worked),
    formatDuration(result.target),
    formatDuration(result.overtime, true),
    String(result.vacationDays),
  ];
}

describe('reference cases §14.1', () => {
  it.each([
    [1, day('2026-11-19', 'w', ['07:15-12:00', '12:45-17:09']), ['9:09', '8:24', '+0:45', '0']],
    [2, day('2026-11-23', 'v'), ['8:24', '8:24', '0:00', '1']],
    [3, day('2026-11-24', 'vw', ['07:30-11:42']), ['8:24', '8:24', '0:00', '0.5']],
    [4, day('2026-11-21', 'w', ['09:00-11:00']), ['2:00', '0:00', '+2:00', '0']],
    [5, day('2026-11-25', 'c'), ['0:00', '8:24', '-8:24', '0']],
    [6, day('2026-12-25', 'p'), ['0:00', '0:00', '0:00', '0']],
    [7, day('2026-11-22', 'v'), ['0:00', '0:00', '0:00', '0']],
    [8, day('2026-11-26', 'sw', ['13:00-17:12']), ['8:24', '8:24', '0:00', '0']],
    [9, day('2026-11-27', null), ['0:00', '0:00', '0:00', '0']],
    [9, day('2026-11-27', null, ['07:00-12:00']), ['0:00', '0:00', '0:00', '0']],
    [10, day('2026-10-25', 'w', ['01:30-03:30']), ['3:00', '0:00', '+3:00', '0']],
  ])('case %i', (_, record, expected) => {
    expect(figures(record)).toEqual(expected);
  });

  const partTime = referenceProfile({
    schedule: [{ validFrom: '2026-01-01', days: ['08:24', '08:24', '04:12', null, null, null, null], percentage: 50 }],
  });

  it.each([
    [17, day('2026-11-16', 'v'), ['8:24', '8:24', '0:00', '1']],
    [18, day('2026-11-18', 'v'), ['4:12', '4:12', '0:00', '0.5']],
    [19, day('2026-11-18', 'vw', ['08:00-10:06']), ['4:12', '4:12', '0:00', '0.25']],
    [20, day('2026-11-19', 'v'), ['0:00', '0:00', '0:00', '0']],
  ])('part-time case %i', (_, record, expected) => {
    expect(figures(record, partTime)).toEqual(expected);
  });
});

describe('evaluateDay', () => {
  it('rounds the credit to whole minutes (½ × 8:23 = 4:12)', () => {
    const odd = referenceProfile({ schedule: [workSchedule('2026-01-01', '08:23')] });
    expect(evaluateDay(odd, day('2026-11-19', 'sw'), '2026-11-19', at).worked).toBe(252);
  });

  it('counts nothing outside the employment period', () => {
    const short = referenceProfile({
      years: [{ year: 2026, employmentStart: '2026-07-01', employmentEnd: '2026-12-31' }],
    });
    const result = evaluateDay(short, day('2026-03-02', 'w', ['08:00-12:00']), '2026-03-02', at);
    expect(result).toMatchObject({ employed: false, worked: 0, target: 0, targetDay: false });
  });

  it('an open interval counts until now today, 0 on a past day (flagged) and 0 on a future day', () => {
    const now = clock('2026-11-20', '09:30');
    const today = evaluateDay(profile, day('2026-11-20', 'w', ['07:12-']), '2026-11-20', now);
    expect(today).toMatchObject({ worked: 138, running: true, missingCheckout: false });
    const past = evaluateDay(profile, day('2026-11-19', 'w', ['07:00-08:00', '09:00-']), '2026-11-19', now);
    expect(past).toMatchObject({ worked: 60, running: false, missingCheckout: true });
    const future = evaluateDay(profile, day('2026-11-23', 'w', ['07:00-']), '2026-11-23', now);
    expect(future).toMatchObject({ worked: 0, running: false, missingCheckout: false });
  });

  it('a day without record or before the first schedule has no target', () => {
    expect(evaluateDay(profile, undefined, '2026-11-19', at)).toMatchObject({
      code: null,
      worked: 0,
      target: 0,
      workingDay: true,
    });
    expect(dailyTarget(profile, '2025-12-31')).toBe(0);
    expect(scheduleOn(profile, '2025-12-31')).toBeUndefined();
  });

  it('the live counter shows the elapsed seconds of the open interval', () => {
    const now = { today: '2026-11-20', now: Date.parse('2026-11-20T09:30:41+01:00') };
    const record = day('2026-11-20', 'w', ['07:00-08:00', '09:00-']);
    expect(workedSeconds(profile, record, '2026-11-20', now)).toBe(60 * 60 + 30 * 60 + 41);
    expect(workedSeconds(profile, day('2026-11-19', 'w', ['07:00-08:00']), '2026-11-19', now)).toBe(3600);
  });
});

describe('schedules', () => {
  const changing = referenceProfile({
    schedule: [
      workSchedule('2026-01-01', '08:24'),
      { validFrom: '2026-08-01', days: ['08:24', '08:24', '04:12', null, null, null, null], percentage: 50 },
    ],
  });

  it('the entry with the latest validFrom ≤ date applies', () => {
    expect(dailyTarget(changing, '2026-07-31')).toBe(504);
    expect(dailyTarget(changing, '2026-08-05')).toBe(252);
    expect(dailyTarget(changing, '2026-08-06')).toBe(0);
    expect(firstValidFrom(changing)).toBe('2026-01-01');
    expect(fullDay(changing.schedule[1]!)).toBe(504);
  });

  it('a year without an entry is fully employed', () => {
    expect(employmentPeriod(profile, 2030)).toEqual({ start: '2030-01-01', end: '2030-12-31' });
  });
});

describe('aggregations §7.4', () => {
  const days = [
    day('2026-11-19', 'w', ['07:15-12:00', '12:45-17:09']),
    day('2026-11-25', 'c'),
    day('2026-11-23', 'v'),
    day('2026-01-05', 'w', ['08:00-17:00']),
  ];
  const withOpening = referenceProfile({ openingBalance: { asOf: '2026-01-01', overtime: '-01:15', vacationDays: 2 } });
  const results = yearResults(withOpening, lookupOf(days), at);

  it('sums the year and adds the opening overtime in the year of asOf', () => {
    const sum = yearTotals(withOpening, results, 2026);
    expect(sum.overtime).toBe(45 - 504 + 36);
    expect(sum.balance).toBe(sum.overtime - 75);
    expect(openingOvertime(withOpening, 2027)).toBe(0);
    expect(results(2026)).toBe(results(2026));
  });

  it('balances up to a date', () => {
    expect(balanceUntil(withOpening, results, '2026-11-19')).toBe(36 + 45 - 75);
    expect(balanceUntil(withOpening, results, '2026-01-04')).toBe(-75);
  });

  it('counts days per code and sums ranges', () => {
    const counts = codeCounts(results(2026));
    expect([...counts]).toEqual([
      ['w', 2],
      ['v', 1],
      ['c', 1],
    ]);
    const week = evaluateRange(withOpening, lookupOf(days), '2026-11-16', '2026-11-22', at);
    expect(totals(week)).toEqual({ target: 504, worked: 549, overtime: 45 });
    expect(resultOn(results(2026), '2026-11-19')?.worked).toBe(549);
  });
});
