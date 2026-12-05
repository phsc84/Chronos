/** Code input with the filtered list of reporting types, code badges and the legend (F2, §17.4). */
import { filterReportingTypes, REPORTING_TYPES, type ReportingType } from '../../domain/reportingTypes.ts';
import { h, replace, type Child } from '../dom.ts';

const LISTBOX_ID = 'code-listbox';

/** One shared popover listbox for every code input. */
class CodeList {
  private readonly list: HTMLUListElement;
  private owner: HTMLInputElement | undefined;
  private options: ReportingType[] = [];
  private active = -1;

  constructor() {
    this.list = h('ul', {
      id: LISTBOX_ID,
      role: 'listbox',
      class: 'code-listbox',
      popover: 'manual',
      'aria-label': 'Reporting types',
    });
    this.list.addEventListener('mousedown', (event) => event.preventDefault());
    this.list.addEventListener('click', (event) => {
      const option = (event.target as Element).closest<HTMLElement>('[data-code]');
      if (option?.dataset.code && this.owner) this.choose(option.dataset.code);
    });
    window.addEventListener('scroll', (event) => event.target !== this.list && this.close(), true);
    window.addEventListener('resize', () => this.close());
    document.body.append(this.list);
  }

  get isOpen(): boolean {
    return this.owner !== undefined;
  }

  open(input: HTMLInputElement): void {
    const parent = input.closest('dialog') ?? document.body;
    if (this.list.parentElement !== parent) {
      if (this.list.matches(':popover-open')) this.list.hidePopover();
      parent.append(this.list);
    }
    this.owner = input;
    const text = input.value.trim().toLowerCase();
    this.options = filterReportingTypes(text);
    const exact = this.options.findIndex((type) => type.code === text);
    this.active = exact >= 0 ? exact : text && this.options.length ? 0 : -1;
    this.render();
    if (!this.list.matches(':popover-open')) this.list.showPopover();
    this.place(input);
    input.setAttribute('aria-expanded', 'true');
  }

  close(): void {
    if (!this.owner) return;
    this.owner.setAttribute('aria-expanded', 'false');
    this.owner.removeAttribute('aria-activedescendant');
    this.owner = undefined;
    if (this.list.matches(':popover-open')) this.list.hidePopover();
  }

  move(step: number): void {
    if (this.options.length === 0) return;
    this.active = (this.active + step + this.options.length) % this.options.length;
    this.render();
    this.list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  /** Takes the highlighted entry; false if there is none. */
  pick(): boolean {
    const option = this.options[this.active];
    if (!option) return false;
    this.choose(option.code);
    return true;
  }

  private choose(code: string): void {
    const input = this.owner;
    if (!input) return;
    input.value = code;
    this.close();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new CustomEvent('code-chosen', { bubbles: true }));
  }

  private render(): void {
    replace(
      this.list,
      this.options.length === 0
        ? h(
            'li',
            { class: 'code-option-empty', role: 'option', 'aria-disabled': 'true', 'aria-selected': 'false' },
            'No matching reporting type',
          )
        : this.options.map((type, index) =>
            h(
              'li',
              {
                id: `code-option-${type.code}`,
                role: 'option',
                class: `code-option cat-${type.category}`,
                'aria-selected': String(index === this.active),
                dataset: { code: type.code },
              },
              codeBadge(type),
              h('span', { class: 'code-option-text' }, h('b', null, type.label), h('small', null, type.help)),
            ),
          ),
    );
    const active = this.options[this.active];
    if (active) this.owner?.setAttribute('aria-activedescendant', `code-option-${active.code}`);
    else this.owner?.removeAttribute('aria-activedescendant');
  }

  /** 4 px below the input, or above if it doesn't fit; 8 px from the window edges. */
  private place(input: HTMLInputElement): void {
    const rect = input.getBoundingClientRect();
    const height = this.list.offsetHeight;
    const below = window.innerHeight - rect.bottom >= height + 8;
    this.list.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - this.list.offsetWidth - 8))}px`;
    this.list.style.top = `${below || rect.top < height + 8 ? rect.bottom + 4 : rect.top - height - 4}px`;
  }
}

let shared: CodeList | undefined;

/** A combobox for a code; picking an entry fires `code-chosen`. */
export function codeInput(attributes: Record<string, unknown>): HTMLInputElement {
  shared ??= new CodeList();
  const list = shared;
  const input = h('input', {
    type: 'text',
    class: 'code-input',
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': 'false',
    'aria-controls': LISTBOX_ID,
    autocomplete: 'off',
    spellcheck: false,
    size: 3,
    maxLength: 2,
    ...attributes,
  });
  input.addEventListener('input', (event) => {
    if (event.isTrusted) list.open(input);
  });
  input.addEventListener('click', () => (list.isOpen ? list.close() : list.open(input)));
  input.addEventListener('blur', () => list.close());
  input.addEventListener('keydown', (event) => {
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && list.isOpen) {
      event.preventDefault();
      list.move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!list.isOpen) list.open(input);
      else if (!list.pick()) list.close();
    } else if (event.key === 'Tab' && list.isOpen) {
      if (!list.pick()) list.close();
    } else if (event.key === 'Escape' && list.isOpen) {
      event.preventDefault();
      list.close();
    }
  });
  return input;
}

export function codeBadge(type: ReportingType): HTMLSpanElement {
  return h('span', { class: `code-badge code-${type.code}` }, type.code);
}

const ROW_NAMES: Partial<Record<string, string>> = { s: 'Sick leave' };
const MATRIX_COLUMNS: [string, string][] = [
  ['', 'Full day'],
  ['w', '½ + ½ Workday'],
  ['v', '½ + ½ Vacation'],
];

/** The single-letter reporting types, one row each in the legend and the Year matrix. */
export const FULL_DAY_TYPES = REPORTING_TYPES.filter((type) => type.code.length === 1);

/** Rows w, c, p, v, s, e; the cells hold the half-day combinations. */
export function codeMatrix(
  rows: readonly ReportingType[],
  cell: (type: ReportingType) => Child,
  { help = true } = {},
): HTMLTableElement {
  return h(
    'table',
    { class: 'legend-matrix' },
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', null, h('span', { class: 'visually-hidden' }, 'Reporting type')),
        MATRIX_COLUMNS.map(([, label]) => h('th', { scope: 'col' }, label)),
      ),
    ),
    h(
      'tbody',
      null,
      rows.map((row) =>
        h(
          'tr',
          { class: `cat-${row.category}` },
          h('th', { scope: 'row' }, ROW_NAMES[row.code] ?? row.label, help ? h('small', null, row.help) : null),
          MATRIX_COLUMNS.map(([suffix]) => {
            const type = REPORTING_TYPES.find((item) => item.code === row.code + suffix);
            return h('td', null, type && cell(type));
          }),
        ),
      ),
    ),
  );
}

/** The collapsible legend of the reporting types, without `c`. */
export function legend(): HTMLDetailsElement {
  return h(
    'details',
    { class: 'legend' },
    h('summary', null, 'Reporting types'),
    codeMatrix(
      FULL_DAY_TYPES.filter((type) => type.code !== 'c'),
      codeBadge,
    ),
  );
}
