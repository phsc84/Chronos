/** Multi-year overview (§7.6). */
import { yearTotals } from '../../domain/calculations.ts';
import { formatDays, formatDuration } from '../../domain/format.ts';
import { vacationYears } from '../../domain/vacation.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { pageHead } from '../components/PageHead.ts';
import { numberCell } from '../components/Table.ts';
import { h, replace } from '../dom.ts';
import { yearHash } from '../routes.ts';
import type { View } from './View.ts';

export class OverviewView implements View {
  readonly element: HTMLElement;
  private readonly app: ChronosApp;
  private readonly table = h('div', { class: 'table-scroll' });

  constructor(app: ChronosApp) {
    this.app = app;
    this.element = pageHead(
      {
        eyebrow: 'All years',
        title: 'Overview',
        description:
          'Overtime includes the opening balance of its year and is not carried over into the next year. Vacation is carried over.',
      },
      this.table,
    );
    this.update();
  }

  update(): void {
    const { profile, results } = this.app;
    const vacation = new Map(vacationYears(profile, results, this.app.clock()).map((entry) => [entry.year, entry]));
    const days = (value: number | undefined): HTMLTableCellElement =>
      numberCell(value === undefined ? '–' : formatDays(value), (value ?? 0) < 0);
    const column = (label: string, className = ''): HTMLTableCellElement =>
      h('th', { scope: 'col', class: `num ${className}`.trim() }, label);
    const group = (label: string, unit: string, span: number): HTMLTableCellElement =>
      h('th', { scope: 'colgroup', colspan: span, class: 'group' }, `${label} `, h('span', { class: 'unit' }, unit));
    const mark = (cell: HTMLTableCellElement, className: string): HTMLTableCellElement => {
      cell.classList.add(className);
      return cell;
    };
    replace(
      this.table,
      h(
        'table',
        { class: 'data-table overview-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col', rowspan: 2 }, 'Year'),
            group('Working time', '(hh:mm)', 3),
            group('Vacation', '(days)', 4),
          ),
          h(
            'tr',
            null,
            column('Target'),
            column('Worked'),
            column('Overtime', 'key'),
            column('Entitlement', 'group-start'),
            column('Carryover'),
            column('Booked'),
            column('Days left', 'key'),
          ),
        ),
        h(
          'tbody',
          null,
          this.app.knownYears().map((year) => {
            const sum = yearTotals(profile, results, year);
            const entry = vacation.get(year);
            return h(
              'tr',
              null,
              h('th', { scope: 'row' }, h('a', { href: yearHash(year) }, String(year))),
              numberCell(formatDuration(sum.target)),
              numberCell(formatDuration(sum.worked)),
              mark(numberCell(formatDuration(sum.balance, true), sum.balance < 0), 'key'),
              mark(days(entry?.entitlement), 'group-start'),
              days(entry?.carryover),
              days(entry?.booked),
              mark(days(entry?.balance), 'key'),
            );
          }),
        ),
      ),
    );
  }
}
