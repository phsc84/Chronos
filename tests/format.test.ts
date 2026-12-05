import { describe, expect, it } from 'vitest';
import {
  errorMessage,
  formatClock,
  formatDateLong,
  formatDateShort,
  formatDays,
  formatDecimalHours,
  formatDuration,
  formatScheduleDays,
  plural,
} from '../src/domain/format.ts';
import { filterReportingTypes, isAbsence, isReportingTypeCode, reportingType } from '../src/domain/reportingTypes.ts';
import { formatHhMm, isDate, isInstant, isoWeek, parseHhMm, toLocalIso } from '../src/domain/time.ts';

describe('display formats (F8)', () => {
  it('durations', () => {
    expect([
      formatDuration(549),
      formatDuration(-45),
      formatDuration(45, true),
      formatDuration(0, true),
      formatDuration(9156),
    ]).toEqual(['9:09', '-0:45', '+0:45', '0:00', '152:36']);
    expect(formatClock(3 * 3600 + 7 * 60 + 5)).toBe('3:07:05');
    expect(formatClock(-61)).toBe('-0:01:01');
    expect([formatHhMm(504), formatHhMm(-75), formatHhMm(1440)]).toEqual(['08:24', '-01:15', '24:00']);
  });

  it('decimal hours, never -0.0', () => {
    expect([
      formatDecimalHours(510),
      formatDecimalHours(45, '.', true),
      formatDecimalHours(-2, '.', true),
      formatDecimalHours(-366, ','),
    ]).toEqual(['8.5', '+0.8', '0.0', '-6,1']);
  });

  it('days, dates and plurals', () => {
    expect(formatDays(14.5)).toBe('14.5');
    expect(formatDateLong('2026-11-20')).toBe('Fri, 20.11.2026');
    expect(formatDateShort('2026-01-05')).toBe('05.01.2026');
    expect([plural(1, 'day'), plural(0, 'file'), plural(9, 'working day')]).toEqual([
      '1 day',
      '0 files',
      '9 working days',
    ]);
    expect(errorMessage(new Error('x'))).toBe('x');
    expect(errorMessage('plain')).toBe('plain');
  });

  it('groups the schedule days', () => {
    expect(formatScheduleDays(['08:24', '08:24', '08:24', '08:24', '08:24', null, null])).toBe('Mon–Fri 8:24');
    expect(formatScheduleDays(['08:24', '08:24', '04:12', null, null, null, null])).toBe('Mon–Tue 8:24, Wed 4:12');
    expect(formatScheduleDays([null, '08:00', null, '08:00', null, null, '02:00'])).toBe(
      'Tue 8:00, Thu 8:00, Sun 2:00',
    );
  });
});

describe('time helpers', () => {
  it('validates dates and instants', () => {
    expect(['2026-02-29', '2024-02-29', '1899-12-31', '3000-01-01', '2026-13-01', 4].map(isDate)).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(
      ['2026-11-20T07:15:00+01:00', '2026-11-20T06:15:00.5Z', '2026-11-20T07:15+01:00', '2026-11-20T25:15:00Z'].map(
        isInstant,
      ),
    ).toEqual([true, true, false, false]);
    expect([parseHhMm('-01:15'), parseHhMm(' 123:45 '), parseHhMm('1:5')]).toEqual([-75, 7425, null]);
  });

  it('ISO weeks and the local offset', () => {
    expect([isoWeek('2026-11-20'), isoWeek('2027-01-01'), isoWeek('2026-12-28'), isoWeek('2021-01-03')]).toEqual([
      47, 53, 53, 53,
    ]);
    expect(toLocalIso(new Date(2026, 6, 1, 12, 0, 5))).toBe('2026-07-01T12:00:05+02:00');
  });
});

describe('reporting types (§6.3)', () => {
  it('knows the codes', () => {
    expect(isReportingTypeCode('vw')).toBe(true);
    expect(isReportingTypeCode('x')).toBe(false);
    expect(isReportingTypeCode(1)).toBe(false);
    expect(reportingType('sv')).toMatchObject({ credit: 1, vacationDays: 0.5, category: 'sickness' });
    expect(() => reportingType('x' as never)).toThrow('Unknown reporting type: x');
    expect(['w', 'c', 'p', 'v', 'sw'].map((code) => isAbsence(code as never))).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
  });

  it('filters by code, then by label word (F2)', () => {
    const codes = (text: string): string[] => filterReportingTypes(text).map((type) => type.code);
    expect(codes('')).toHaveLength(11);
    expect(codes('w')).toEqual(['w', 'vw', 'sw', 'ew']);
    expect(codes(' V ')).toEqual(['v', 'vw', 'sv', 'ev']);
    expect(codes('h')).toEqual(['p']);
    expect(codes('sick')).toEqual(['s', 'sw', 'sv']);
    expect(codes('zz')).toEqual([]);
  });
});
