/** Line chart of the overtime balance of a year (F6, §17.4). */
import { formatDuration } from '../../domain/format.ts';
import { h, uniqueId } from '../dom.ts';
import { svg } from '../icons.ts';

export interface BalancePoint {
  month: string;
  /** Running balance at the end of the month. */
  minutes: number;
  /** The month lies after today (planned entries only). */
  planned: boolean;
}

const HOUR = 60;
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/** Whole-hour ticks: the first step giving at most five intervals, always including 0. */
export function balanceTicks(min: number, max: number): number[] {
  const hours = Math.max(max - min, HOUR) / HOUR;
  const step = (STEPS.find((candidate) => hours / candidate <= 5) ?? hours) * HOUR;
  const ticks: number[] = [];
  for (let tick = Math.floor(min / step) * step; tick < max + step; tick += step) ticks.push(tick);
  if (ticks.length < 2) ticks.push((ticks[0] ?? 0) + step);
  return ticks;
}

export function balanceChart(opening: number, points: readonly BalancePoint[]): HTMLElement {
  const values = [opening, ...points.map((point) => point.minutes)];
  const ticks = balanceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const top = ticks.at(-1) ?? 0;
  const bottom = ticks[0] ?? 0;
  const y = (minutes: number): number => ((top - minutes) / (top - bottom)) * 100;
  const coordinates = values.map((minutes, index) => `${index},${y(minutes)}`);
  const actual = points.filter((point) => !point.planned).length;
  const labelled = actual > 0 ? actual - 1 : points.length - 1;
  const line = (from: number, to: number, className: string): SVGElement[] =>
    to > from
      ? [
          svg('polyline', {
            class: className,
            points: coordinates.slice(from, to + 1).join(' '),
            'vector-effect': 'non-scaling-stroke',
          }),
        ]
      : [];
  const plot = h(
    'div',
    { class: 'balance-plot' },
    svg(
      'svg',
      { viewBox: `0 0 ${points.length} 100`, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
      ...ticks.map((tick) =>
        svg('line', {
          class: tick === 0 ? 'zero' : 'grid',
          x1: 0,
          x2: points.length,
          y1: y(tick),
          y2: y(tick),
          'vector-effect': 'non-scaling-stroke',
        }),
      ),
      ...line(0, actual, 'balance-line'),
      ...line(actual, points.length, 'balance-line planned'),
    ),
  );
  const x = (index: number): string => `${((index + 1) / points.length) * 100}%`;
  points.forEach((point, index) => {
    const tone = [point.planned ? 'planned' : '', point.minutes < 0 ? 'negative' : ''].filter(Boolean).join(' ');
    const dot = h('span', { class: `balance-dot ${tone} ${index === labelled ? 'labelled' : ''}` });
    const left = x(index);
    dot.style.left = left;
    dot.style.top = `${y(point.minutes)}%`;
    plot.append(dot);
    if (index !== labelled) return;
    const value = h(
      'span',
      { class: `balance-value ${tone} ${point.minutes < 0 ? 'below' : ''}` },
      formatDuration(point.minutes, true),
    );
    value.style.left = left;
    value.style.top = `${y(point.minutes)}%`;
    if (index >= points.length - 2) value.style.setProperty('--shift-x', '-100%');
    plot.append(value);
  });
  const titleId = uniqueId('balance');
  return h(
    'section',
    { class: 'balance-card', 'aria-labelledby': titleId },
    h('h3', { id: titleId, class: 'balance-title' }, 'Overtime balance'),
    h(
      'div',
      { class: 'balance-chart', 'aria-hidden': 'true' },
      h(
        'div',
        { class: 'balance-y' },
        [...ticks].reverse().map((tick) => h('span', null, formatDuration(tick, true))),
      ),
      plot,
      h(
        'div',
        { class: 'balance-x' },
        points.map((point, index) => {
          const label = h('span', null, point.month.charAt(0));
          label.style.left = x(index);
          return label;
        }),
      ),
    ),
    h(
      'ol',
      { class: 'visually-hidden' },
      points.map((point) =>
        h('li', null, `${point.month}: ${formatDuration(point.minutes, true)}${point.planned ? ' (planned)' : ''}`),
      ),
    ),
    opening
      ? h('p', { class: 'balance-note' }, `Starts with the opening balance of ${formatDuration(opening, true)}.`)
      : null,
    actual < points.length ? h('p', { class: 'balance-note' }, 'Light line: planned entries only.') : null,
  );
}
