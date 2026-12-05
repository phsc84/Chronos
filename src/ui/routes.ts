/** View addresses and navigation limits (F6, §17.6). */
import { addDays, isDate, monthRange, pad, weekStart, yearOf } from '../domain/time.ts';
import type { NavigationRange } from '../app/useCases.ts';

export type Route =
  | { view: 'report'; week?: string }
  | { view: 'year'; year: number; month?: number }
  | { view: 'overview' }
  | { view: 'profile' }
  | { view: 'settings' };

/** `YYYY-MM` of a month, normalised. */
export function monthKey(year: number, month: number): string {
  const date = new Date(year, month - 1, 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function yearHash(year: number, month?: number): string {
  return month ? `#/year/${year}/${pad(month)}` : `#/year/${year}`;
}

export function reportHash(week?: string): string {
  return week ? `#/report/${week}` : '#/report';
}

/** The first and last Monday of the weeks touching the navigation range. */
export function weekRange(range: NavigationRange): { first: string; last: string } {
  const lastDay = monthRange(yearOf(range.last), Number(range.last.slice(5, 7))).to;
  return { first: weekStart(`${range.first}-01`), last: weekStart(lastDay) };
}

/** The address of the week `steps` weeks from `monday`, or `null` outside the range. */
export function weekStepHash(monday: string, steps: number, today: string, range: NavigationRange): string | null {
  const target = addDays(monday, steps * 7);
  const limits = weekRange(range);
  if (target < limits.first || target > limits.last) return null;
  return reportHash(target === weekStart(today) ? undefined : target);
}

export function routeHash(route: Route): string {
  switch (route.view) {
    case 'report':
      return reportHash(route.week);
    case 'year':
      return yearHash(route.year, route.month);
    case 'overview':
    case 'profile':
    case 'settings':
      return `#/${route.view}`;
  }
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Resolves an address; weeks and years are clamped to the navigation range. */
export function parseRoute(hash: string, today: string, range: NavigationRange): Route {
  const [view = '', first = '', second = ''] = hash.replace(/^#\/?/, '').split('/');
  if (view === 'year' || view === 'month') {
    const month =
      view === 'month'
        ? MONTH.test(first)
          ? first
          : ''
        : MONTH.test(`${first}-${second}`)
          ? `${first}-${second}`
          : '';
    const requested = month ? yearOf(month) : /^\d{4}$/.test(first) ? Number(first) : yearOf(today);
    const year = Math.min(Math.max(requested, yearOf(range.first)), yearOf(range.last));
    const expanded =
      month && yearOf(month) === year && month >= range.first && month <= range.last
        ? Number(month.slice(5, 7))
        : undefined;
    return expanded ? { view: 'year', year, month: expanded } : { view: 'year', year };
  }
  if (view === 'overview' || view === 'profile' || view === 'settings') return { view };
  const limits = weekRange(range);
  const monday = view === 'report' && isDate(first) ? weekStart(first) : weekStart(today);
  const week = monday < limits.first ? limits.first : monday > limits.last ? limits.last : monday;
  return week === weekStart(today) ? { view: 'report' } : { view: 'report', week };
}
