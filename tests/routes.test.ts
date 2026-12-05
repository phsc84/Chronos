import { describe, expect, it } from 'vitest';
import { monthKey, parseRoute, reportHash, routeHash, weekRange, weekStepHash, yearHash } from '../src/ui/routes.ts';

const today = '2026-11-20';
const range = { first: '2026-11', last: '2027-12' };
const parse = (hash: string): string => routeHash(parseRoute(hash, today, range));

describe('routes (§17.6)', () => {
  it('resolves the views', () => {
    expect(parse('')).toBe('#/report');
    expect(parse('#/today')).toBe('#/report');
    expect(parse('#/unknown/x')).toBe('#/report');
    expect(parse('#/report/2026-11-18')).toBe('#/report');
    expect(parse('#/report/2026-12-03')).toBe('#/report/2026-11-30');
    expect(parse('#/report/2026-02-31')).toBe('#/report');
    expect(parse('#/overview')).toBe('#/overview');
    expect(parse('#/profile')).toBe('#/profile');
    expect(parse('#/settings')).toBe('#/settings');
  });

  it('clamps weeks and years to the navigation range', () => {
    expect(parse('#/report/2020-01-01')).toBe('#/report/2026-10-26');
    expect(parse('#/report/2030-01-01')).toBe('#/report/2027-12-27');
    expect(weekRange(range)).toEqual({ first: '2026-10-26', last: '2027-12-27' });
    expect(parse('#/year')).toBe('#/year/2026');
    expect(parse('#/year/2020')).toBe('#/year/2026');
    expect(parse('#/year/2031')).toBe('#/year/2027');
  });

  it('expands a month only inside the range and an unclamped year', () => {
    expect(parse('#/year/2027/03')).toBe('#/year/2027/03');
    expect(parse('#/year/2026/03')).toBe('#/year/2026');
    expect(parse('#/year/2020/12')).toBe('#/year/2026');
    expect(parse('#/year/2026/13')).toBe('#/year/2026');
    expect(parse('#/month/2026-12')).toBe('#/year/2026/12');
    expect(parse('#/month/2026-1')).toBe('#/year/2026');
  });

  it('steps weeks inside the range', () => {
    expect(weekStepHash('2026-11-16', 1, today, range)).toBe('#/report/2026-11-23');
    expect(weekStepHash('2026-11-23', -1, today, range)).toBe('#/report');
    expect(weekStepHash('2026-10-26', -1, today, range)).toBeNull();
    expect(weekStepHash('2027-12-27', 1, today, range)).toBeNull();
  });

  it('builds addresses', () => {
    expect(yearHash(2026, 3)).toBe('#/year/2026/03');
    expect(reportHash()).toBe('#/report');
    expect(monthKey(2026, 13)).toBe('2027-01');
  });
});
