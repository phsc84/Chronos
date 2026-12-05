import { describe, expect, it } from 'vitest';
import { yearResults } from '../src/domain/calculations.ts';
import { workSchedule } from '../src/domain/days.ts';
import {
  additionalDays,
  ageIn,
  baseEntitlement,
  entitlement,
  openingYear,
  roundHalf,
  vacationYear,
  vacationYears,
} from '../src/domain/vacation.ts';
import { clock, day, lookupOf, referenceProfile } from './helpers.ts';

describe('entitlement, reference cases §14.1', () => {
  it('11: full year at 46', () => {
    expect(entitlement(referenceProfile(), 2026)).toBe(28);
  });

  it('12: from 1 July (184 days)', () => {
    const profile = referenceProfile({
      years: [{ year: 2026, employmentStart: '2026-07-01', employmentEnd: '2026-12-31' }],
    });
    expect(entitlement(profile, 2026)).toBe(14);
  });

  it('13: 2030 at 50 with one additional day', () => {
    const profile = referenceProfile({
      years: [{ year: 2030, employmentStart: '2030-01-01', employmentEnd: '2030-12-31' }],
      additionalVacation: [{ year: 2030, days: 1, remark: 'Service anniversary' }],
    });
    expect(ageIn(profile, 2030)).toBe(50);
    expect(baseEntitlement(profile, 2030)).toBe(30);
    expect(entitlement(profile, 2030)).toBe(31);
  });

  it('14: from 1 April (275 days)', () => {
    const profile = referenceProfile({
      years: [{ year: 2026, employmentStart: '2026-04-01', employmentEnd: '2026-12-31' }],
    });
    expect(entitlement(profile, 2026)).toBe(21);
  });

  it('15: 50 % with one additional day', () => {
    const profile = referenceProfile({
      schedule: [workSchedule('2026-01-01', '04:12', [1, 2, 3, 4, 5], 50)],
      additionalVacation: [{ year: 2026, days: 1 }],
    });
    expect(entitlement(profile, 2026)).toBe(15);
  });

  it('16: 100 % until 30 June, 60 % from 1 July', () => {
    const profile = referenceProfile({
      schedule: [workSchedule('2026-01-01', '08:24'), workSchedule('2026-07-01', '05:02', [1, 2, 3, 4, 5], 60)],
    });
    expect(entitlement(profile, 2026)).toBe(22.5);
  });

  it('is 0 without an employment period, and days before the first schedule add 0', () => {
    expect(entitlement(referenceProfile(), 2027)).toBe(0);
    const late = referenceProfile({ schedule: [workSchedule('2026-07-01', '08:24')] });
    expect(entitlement(late, 2026)).toBe(14);
  });
});

describe('helpers', () => {
  it('rounds to the nearest half day', () => {
    expect([roundHalf(14.12), roundHalf(14.25), roundHalf(21.1), roundHalf(22.35), roundHalf(-0.3)]).toEqual([
      14, 14.5, 21, 22.5, -0.5,
    ]);
  });

  it('uses no bracket below the first fromAge', () => {
    const profile = referenceProfile({ vacationEntitlement: [{ fromAge: 60, days: 30 }] });
    expect(baseEntitlement(profile, 2026)).toBe(0);
    expect(additionalDays(profile, 2026)).toBe(0);
  });
});

describe('vacationYears', () => {
  const profile = referenceProfile({
    years: [
      { year: 2025, employmentStart: '2025-01-01', employmentEnd: '2025-12-31' },
      { year: 2026, employmentStart: '2026-01-01', employmentEnd: '2026-12-31' },
      { year: 2027, employmentStart: '2027-01-01', employmentEnd: '2027-12-31' },
    ],
    schedule: [workSchedule('2025-01-01', '08:24')],
    openingBalance: { asOf: '2025-06-01', overtime: '00:00', vacationDays: 3.5 },
  });
  const days = [
    day('2025-03-03', 'v'),
    day('2026-11-19', 'v'),
    day('2026-11-23', 'vw', ['08:00-12:12']),
    day('2026-12-21', 'ev'),
  ];
  const now = clock('2026-11-20');
  const results = yearResults(profile, lookupOf(days), now);

  it('carries the balance over and splits taken and planned', () => {
    const [y2025, y2026, y2027] = vacationYears(profile, results, now);
    expect(y2025).toMatchObject({ year: 2025, entitlement: 28, carryover: 3.5, booked: 1, balance: 30.5 });
    expect(y2026).toMatchObject({ carryover: 30.5, taken: 1, planned: 1, booked: 2, balance: 56.5 });
    expect(y2027?.carryover).toBe(56.5);
    expect(openingYear(profile)).toBe(2025);
  });

  it('starts with the opening balance in the first year from asOf on', () => {
    const later = { ...profile, openingBalance: { asOf: '2026-01-01', overtime: '00:00', vacationDays: -2 } };
    const list = vacationYears(later, yearResults(later, lookupOf(days), now), now);
    expect(list.map((entry) => entry.carryover)).toEqual([0, -2, list[1]!.balance]);
    expect(
      openingYear({ ...profile, openingBalance: { asOf: '2030-01-01', overtime: '00:00', vacationDays: 1 } }),
    ).toBeUndefined();
    expect(openingYear(referenceProfile())).toBeUndefined();
  });

  it('finds one year', () => {
    expect(vacationYear(profile, results, 2026, now)?.balance).toBe(56.5);
    expect(vacationYear(profile, results, 2030, now)).toBeUndefined();
  });
});
