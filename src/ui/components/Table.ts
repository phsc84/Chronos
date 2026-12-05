/** Data tables (§17.4). */
import { h, type Child } from '../dom.ts';

export type Column = string | { num: string } | { center: string };

function headerCell(column: Column): HTMLTableCellElement {
  if (typeof column === 'string') return h('th', { scope: 'col' }, column);
  return 'num' in column
    ? h('th', { scope: 'col', class: 'num' }, column.num)
    : h('th', { scope: 'col', class: 'center' }, column.center);
}

export function dataTable(columns: readonly Column[], rows: Child, { compact = false } = {}): HTMLTableElement {
  return h(
    'table',
    { class: compact ? 'data-table compact' : 'data-table' },
    h('thead', null, h('tr', null, columns.map(headerCell))),
    h('tbody', null, rows),
  );
}

/** A right-aligned number cell, red when negative. */
export function numberCell(text: string, negative = false): HTMLTableCellElement {
  return h('td', { class: negative ? 'num negative' : 'num' }, text);
}
