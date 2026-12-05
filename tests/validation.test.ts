import { describe, expect, it } from 'vitest';
import {
  dayIssues,
  dayRecordProblems,
  hasErrors,
  headerProblems,
  schemaVersionProblem,
  validateProfile,
} from '../src/domain/validation.ts';
import { clock, day, interval, OPTIONS, referenceProfile } from './helpers.ts';
import type { DayRecord } from '../src/domain/model.ts';

const profile = referenceProfile();
const now = clock('2026-11-20', '09:30');
const codes = (record: DayRecord, subject = profile, options = OPTIONS): string[] =>
  dayIssues(subject, record, now, options).map((issue) => `${issue.severity}:${issue.code}`);

describe('dayIssues (§16.5)', () => {
  it('a complete workday has no issues', () => {
    expect(codes(day('2026-11-19', 'w', ['07:15-12:00', '12:45-17:09']))).toEqual([]);
  });

  it('flags the date outside the employment period and before the first working hours', () => {
    const short = referenceProfile({
      years: [{ year: 2026, employmentStart: '2026-07-01', employmentEnd: '2026-12-31' }],
    });
    expect(codes(day('2026-03-02', 'w', ['08:00-12:00']), short)).toEqual(['error:outside-employment']);
    expect(codes(day('2025-12-15', 'v'))).toEqual(['error:no-target']);
    expect(codes(day('2025-12-15', null))).toEqual([]);
  });

  it('checks the times of each interval', () => {
    const date = '2026-11-19';
    const next = { in: interval(date, '08:00-09:00').in, out: interval('2026-11-20', '08:00-09:00').out };
    expect(codes(day(date, 'w', [], { intervals: [next] }))).toEqual(['error:outside-day', 'warning:long-day']);
    expect(dayIssues(profile, day(date, 'w', [], { intervals: [next] }), now, OPTIONS)[0]?.message).toBe(
      'Check-out must lie on this day (24:00 at the latest).',
    );
    const before = { in: interval('2026-11-18', '23:00-23:30').in, out: interval(date, '01:00-02:00').out };
    expect(codes(day(date, 'w', [], { intervals: [before] }))).toEqual(['error:outside-day']);
    expect(codes(day(date, 'w', ['09:00-08:00']))).toEqual(['error:out-before-in']);
    expect(codes(day(date, 'w', ['10:00-11:00', '08:00-09:00']))).toEqual(['error:unsorted']);
    expect(codes(day(date, 'w', ['08:00-10:00', '09:00-11:00']))).toEqual(['error:overlap']);
    expect(codes(day(date, 'w', ['08:00-10:00', '10:00-11:00']))).toEqual([]);
    expect(codes(day(date, 'w', ['08:00-', '09:00-']))).toEqual(['error:overlap', 'error:several-open']);
    expect(codes(day('2026-11-20', 'w', ['20:00-24:00']))).toEqual([]);
  });

  it('flags a missing check-out on a past day only', () => {
    expect(codes(day('2026-11-19', 'w', ['08:00-']))).toEqual(['warning:missing-checkout']);
    expect(codes(day('2026-11-20', 'w', ['08:00-']))).toEqual([]);
  });

  it('checks codes against times', () => {
    expect(dayIssues(profile, day('2026-11-19', 'w'), now, OPTIONS)[0]?.message).toBe('Workday without times.');
    expect(dayIssues(profile, day('2026-11-19', 'vw'), now, OPTIONS)[0]?.message).toBe(
      '“vw” needs check-in/out times.',
    );
    expect(codes(day('2026-11-19', 'v', ['08:00-09:00']))).toEqual(['warning:times-unexpected']);
    expect(codes(day('2026-11-22', 'v'))).toEqual(['warning:absence-day-off']);
    expect(codes(day('2026-11-22', 'p', ['08:00-09:00']))).toEqual([]);
    expect(codes(day('2026-11-19', null, ['08:00-09:00']))).toEqual(['warning:no-code']);
  });

  it('warns about long days and checks the note', () => {
    expect(codes(day('2026-11-19', 'w', ['06:00-19:00']))).toEqual(['warning:long-day']);
    expect(
      dayIssues(profile, day('2026-11-19', 'w', ['06:00-19:00']), now, { dailyWarningHours: 12.5 })[0]?.message,
    ).toBe('More than 12.5 hours worked.');
    expect(codes(day('2026-11-19', null, [], { note: 'x'.repeat(501) }))).toEqual(['error:note-length']);
    expect(codes(day('2026-11-19', null, [], { note: 'a\r\nb' }))).toEqual(['error:note-lines']);
    expect(codes(day('2026-11-19', null, [], { note: 'x'.repeat(500) }))).toEqual([]);
    expect(hasErrors(dayIssues(profile, day('2026-11-19', null, [], { note: 'a\nb' }), now, OPTIONS))).toBe(true);
  });
});

describe('validateProfile', () => {
  it('accepts the reference profile', () => {
    expect(validateProfile(referenceProfile())).toEqual([]);
    expect(
      validateProfile({
        ...referenceProfile(),
        openingBalance: { asOf: '2026-01-01', overtime: '-01:15', vacationDays: -1.5 },
      }),
    ).toEqual([]);
  });

  it('reports the schema version alone', () => {
    expect(validateProfile([])).toEqual(['the profile must be a JSON object']);
    expect(validateProfile({ schemaVersion: 2 })).toEqual([
      'schemaVersion 2 is newer than this version of Chronos supports (1). Update Chronos.',
    ]);
    expect(validateProfile({})).toEqual(['schemaVersion is missing or invalid']);
    expect(schemaVersionProblem(1)).toBeNull();
  });

  it('collects all errors', () => {
    const broken = {
      schemaVersion: 1,
      userId: 'X',
      displayName: 3,
      birthDate: '1980-02-30',
      schedule: [
        { validFrom: '2026-02-01', days: ['08:24', '25:00', '00:00', 'x', null, null, null], percentage: 0 },
        { validFrom: '2026-02-01', days: [null, null, null, null, null, null, null], percentage: 100 },
        { validFrom: '2026-03-01', days: ['08:24'], percentage: 50 },
        { validFrom: 'later' },
      ],
      vacationEntitlement: [{ fromAge: 10, days: 25.3 }],
      additionalVacation: [
        { year: 1800, days: 1 },
        { year: 2026, days: 1, remark: 4 },
      ],
      years: [
        { year: 2026, employmentStart: '2026-01-01', employmentEnd: '2026-12-31' },
        { year: 2026, employmentStart: '2026-12-31', employmentEnd: '2026-01-01' },
        { year: 2027, employmentStart: '2026-01-01', employmentEnd: '2027-12-31' },
        { year: 2028 },
      ],
      openingBalance: { asOf: '2026-01-01', overtime: '1:5', vacationDays: 0 },
      updatedAt: 'yesterday',
    };
    expect(validateProfile(broken)).toEqual([
      'userId must match [a-z0-9_-]{2,48}',
      'displayName must be a string',
      'birthDate must be a date (YYYY-MM-DD)',
      'schedule[0]: Tue must be HH:MM (up to 24:00) or empty',
      'schedule[0]: Wed must be HH:MM (up to 24:00) or empty',
      'schedule[0]: Thu must be HH:MM (up to 24:00) or empty',
      'schedule[0].percentage must be 1–100',
      'schedule: 2026-02-01 is listed twice',
      'schedule[1] needs at least one working day',
      'schedule[2].days needs seven entries, Monday first',
      'schedule[3].validFrom must be a date',
      'vacationEntitlement[0] needs fromAge (whole number) and days (steps of 0.5)',
      'vacationEntitlement needs an entry with fromAge 0',
      'additionalVacation[0] needs year (1900–2999) and days (steps of 0.5)',
      'additionalVacation[1].remark must be a string',
      'years: 2026 is listed twice',
      'years[1]: employmentStart is after employmentEnd',
      'years[2]: the employment period must lie in 2027',
      'years[3] needs year (1900–2999), employmentStart and employmentEnd',
      'schedule: the first working hours must be valid from 2026-01-01 (start of the employment in 2026) or earlier',
      'openingBalance needs asOf (date), overtime (HH:MM) and vacationDays (steps of 0.5)',
      'updatedAt must be an ISO 8601 timestamp',
    ]);
  });

  it('reports missing lists', () => {
    expect(
      validateProfile({
        ...referenceProfile(),
        schedule: [],
        vacationEntitlement: [],
        additionalVacation: {},
        years: null,
      }),
    ).toEqual([
      'schedule needs at least one entry',
      'vacationEntitlement needs at least one entry',
      'additionalVacation must be a list',
      'years must be a list',
    ]);
  });
});

describe('file structure', () => {
  it('checks the header', () => {
    expect(headerProblems({ type: 'header', schemaVersion: 1, userId: 'peter-parker', year: 2026 })).toEqual([]);
    expect(headerProblems({ type: 'day' })).toEqual(['the first line must be the header ({"type":"header",…})']);
    expect(headerProblems({ type: 'header', schemaVersion: 2 })).toHaveLength(1);
    expect(headerProblems({ type: 'header', schemaVersion: 1, userId: 'P', year: 3000 })).toEqual([
      'header userId is invalid',
      'header year is invalid',
    ]);
  });

  it('checks day records', () => {
    expect(dayRecordProblems(day('2026-11-19', 'w', ['08:00-']), 2026)).toEqual([]);
    expect(dayRecordProblems({ type: 'header' }, 2026)).toEqual(['expected a day record ({"type":"day",…})']);
    expect(
      dayRecordProblems(
        { type: 'day', date: '2025-01-01', code: 'x', intervals: [{ in: '08:00', out: null }], note: 1, updatedAt: '' },
        2026,
      ),
    ).toEqual([
      "date 2025-01-01 isn't in 2026",
      'unknown code "x"',
      'intervals[0] needs in (timestamp) and out (timestamp or null)',
      'note must be a string',
      'updatedAt must be an ISO 8601 timestamp',
    ]);
    expect(
      dayRecordProblems(
        { type: 'day', date: 'today', code: null, intervals: {}, updatedAt: '2026-11-19T17:09:30Z' },
        2026,
      ),
    ).toEqual(['date must be YYYY-MM-DD', 'intervals must be a list']);
  });
});
