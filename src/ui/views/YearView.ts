/** Year: summary, vacation, overtime balance and the months with their day grids (F6). */
import type { VacationYear } from '../../domain/model.ts';
import { codeCounts, openingOvertime, totals, type Totals } from '../../domain/calculations.ts';
import { formatDays, formatDuration, MONTHS } from '../../domain/format.ts';
import { monthRange, yearOf } from '../../domain/time.ts';
import { vacationYear } from '../../domain/vacation.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { balanceChart, type BalancePoint } from '../components/BalanceChart.ts';
import { codeBadge, codeMatrix, FULL_DAY_TYPES } from '../components/CodeSelect.ts';
import { DayGrid, gridHint, placeGridHeaders } from '../components/DayGrid.ts';
import { notice } from '../components/Notice.ts';
import { navArrow, pageHead } from '../components/PageHead.ts';
import { yearMenu } from '../components/PeriodMenu.ts';
import { numberCell } from '../components/Table.ts';
import { h, replace, uniqueId } from '../dom.ts';
import { icon } from '../icons.ts';
import { monthKey, yearHash } from '../routes.ts';
import type { View } from './View.ts';

interface Month {
  from: string;
  to: string;
  cells: HTMLTableCellElement[];
  /** Only for months in the navigation range. */
  toggle: HTMLButtonElement | null;
  days: HTMLTableRowElement;
  grid?: DayGrid;
}

const totalCells = (): HTMLTableCellElement[] => [numberCell(''), numberCell(''), numberCell('')];

function fillTotals(cells: HTMLTableCellElement[], sum: Totals): void {
  (
    [
      [sum.target, false],
      [sum.worked, false],
      [sum.overtime, true],
    ] as const
  ).forEach(([minutes, signed], index) => {
    const cell = cells[index];
    if (!cell) return;
    cell.textContent = formatDuration(minutes, signed);
    cell.classList.toggle('negative', signed && minutes < 0);
  });
}

function vacationCard(vacation: VacationYear): HTMLElement {
  const signedDays = (days: number, sign: string): string => `${days < 0 ? '−' : sign} ${formatDays(Math.abs(days))}`;
  const row = (label: string, value: string, className?: string): HTMLTableRowElement =>
    h('tr', { class: className }, h('th', { scope: 'row' }, label), h('td', null, value));
  return h(
    'section',
    { class: `vacation-card${vacation.balance < 0 ? ' warning' : ''}`, 'aria-label': 'Vacation' },
    h(
      'table',
      { class: 'legend-matrix' },
      h('thead', null, h('tr', null, h('th', { scope: 'col', colspan: 2 }, 'Vacation'))),
      h(
        'tbody',
        null,
        row('Entitlement', formatDays(vacation.entitlement)),
        row('Carryover', signedDays(vacation.carryover, '+')),
        row('Booked', signedDays(-vacation.booked, '−'), 'booked'),
        row('taken', formatDays(vacation.taken), 'booked part'),
        row('planned', formatDays(vacation.planned), 'booked part'),
        row('Days left', formatDays(vacation.balance), 'total'),
      ),
    ),
  );
}

export class YearView implements View {
  readonly element: HTMLElement;
  private readonly app: ChronosApp;
  private readonly year: number;
  private readonly days = h('div');
  private readonly totalCells = totalCells();
  private readonly months: Month[];
  private readonly toggleAll = h(
    'button',
    {
      type: 'button',
      class: 'month-toggle',
      'aria-expanded': 'false',
      onclick: () => this.setAll(!this.allExpanded()),
    },
    icon('chevronsRight'),
    'All months',
  );

  constructor(app: ChronosApp, year: number, month?: number) {
    this.app = app;
    this.year = year;
    const range = app.navigationRange(app.clock());
    this.months = MONTHS.map((name, index) => this.month(name, index + 1, range.first, range.last));
    const table = h(
      'table',
      { class: 'months-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, this.toggleAll),
          ['Target', 'Worked', 'Overtime'].map((label) => h('th', { scope: 'col', class: 'num' }, label)),
        ),
      ),
      h(
        'tbody',
        null,
        this.months.map((entry, index) => [
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, entry.toggle ?? h('span', { class: 'month-name' }, MONTHS[index])),
            entry.cells,
          ),
          entry.days,
        ]),
      ),
      h('tfoot', null, h('tr', null, h('th', { scope: 'row' }, 'Year'), this.totalCells)),
    );
    this.element = pageHead(
      {
        eyebrow: 'Year',
        title: String(year),
        sizers: ['8888'],
        description: 'Days per reporting type, vacation, overtime balance and working time per month.',
        before: navArrow(year > yearOf(range.first) ? yearHash(year - 1) : null, 'Previous year', 'chevronLeft'),
        after: navArrow(year < yearOf(range.last) ? yearHash(year + 1) : null, 'Next year', 'chevronRight'),
        menu: yearMenu(range, year),
      },
      h('section', { class: 'panel days-panel' }, h('h2', { class: 'panel-title' }, `Summary ${year}`), this.days),
      h('section', { class: 'panel months-panel' }, h('h2', { class: 'panel-title' }, 'Working time'), table),
      gridHint(),
    );
    const expanded = month === undefined ? undefined : this.months[month - 1];
    if (expanded?.toggle) this.setExpanded(expanded, true);
    this.update();
  }

  private month(name: string, number: number, first: string, last: string): Month {
    const key = monthKey(this.year, number);
    const id = uniqueId('month-days');
    const entry: Month = {
      ...monthRange(this.year, number),
      cells: totalCells(),
      toggle: null,
      days: h('tr', { id, class: 'month-days', hidden: true }, h('td', { colspan: 4 })),
    };
    if (key >= first && key <= last) {
      entry.toggle = h(
        'button',
        {
          type: 'button',
          class: 'month-toggle',
          'aria-expanded': 'false',
          'aria-controls': id,
          onclick: () => this.setExpanded(entry, entry.days.hidden !== false),
        },
        icon('chevronRight'),
        name,
      );
    }
    return entry;
  }

  private setExpanded(month: Month, expanded: boolean): void {
    month.days.hidden = !expanded;
    month.toggle?.setAttribute('aria-expanded', String(expanded));
    if (expanded) {
      if (month.grid) {
        month.grid.update();
      } else {
        month.grid = new DayGrid(this.app, month.from, month.to);
        month.days.firstElementChild?.append(month.grid.element);
      }
    }
    this.syncToggleAll();
    placeGridHeaders();
  }

  private allExpanded(): boolean {
    return this.months.every((month) => !month.toggle || !month.days.hidden);
  }

  private setAll(expanded: boolean): void {
    for (const month of this.months) if (month.toggle) this.setExpanded(month, expanded);
  }

  private syncToggleAll(): void {
    const expanded = this.allExpanded();
    this.toggleAll.setAttribute('aria-expanded', String(expanded));
    this.toggleAll.title = expanded ? 'Collapse all months' : 'Expand all months';
  }

  update(): void {
    const { profile } = this.app;
    const clock = this.app.clock();
    const results = this.app.results(this.year);
    const opening = openingOvertime(profile, this.year);
    const points: BalancePoint[] = [];
    let balance = opening;
    for (const [index, month] of this.months.entries()) {
      const sum = totals(results.filter((result) => result.date >= month.from && result.date <= month.to));
      balance += sum.overtime;
      points.push({ month: MONTHS[index] ?? '', minutes: balance, planned: month.from > clock.today });
      fillTotals(month.cells, sum);
      if (!month.days.hidden) month.grid?.update();
    }
    fillTotals(this.totalCells, totals(results));
    this.syncToggleAll();
    const vacation = vacationYear(profile, this.app.results, this.year, clock);
    const counts = codeCounts(results);
    replace(
      this.days,
      vacation
        ? null
        : notice('info', `No employment period for ${this.year}. It is added with the first entry, or in the profile.`),
      vacation && vacation.balance < 0 ? notice('warning', 'The vacation balance is negative.') : null,
      h(
        'div',
        { class: 'days-body' },
        codeMatrix(
          FULL_DAY_TYPES,
          (type) => {
            const count = counts.get(type.code) ?? 0;
            return h(
              'span',
              { class: type.vacationDays > 0 ? 'day-count books-vacation' : 'day-count' },
              codeBadge(type),
              h('span', null, count ? String(count) : '–'),
            );
          },
          { help: false },
        ),
        vacation ? [vacationCard(vacation), balanceChart(opening, points)] : null,
      ),
    );
  }
}
