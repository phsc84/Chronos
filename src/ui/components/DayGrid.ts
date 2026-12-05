/** The day grid of a week or a month (F2, §17.4, §17.8). */
import type { Clock, DayResult, Issue } from '../../domain/model.ts';
import { intervalAt, intervalMinutes } from '../../domain/days.ts';
import { formatDateLong, formatDecimalHours, formatDuration } from '../../domain/format.ts';
import { isReportingTypeCode, reportingType } from '../../domain/reportingTypes.ts';
import { dateRange, formatHhMm } from '../../domain/time.ts';
import { parseTimeInput } from '../../domain/timeInput.ts';
import { hasErrors } from '../../domain/validation.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { h, selectOnFocus, uniqueId } from '../dom.ts';
import { icon } from '../icons.ts';
import { codeInput } from './CodeSelect.ts';

const MIN_PAIRS = 2;

const hasFigures = (result: DayResult): boolean => result.target > 0 || result.worked !== 0;

interface Figure {
  label: string;
  minutes(result: DayResult): number;
  shown(result: DayResult): boolean;
  signed?: boolean;
}

const FIGURES: Figure[] = [
  { label: 'Target', minutes: (result) => result.target, shown: (result) => result.target > 0 },
  { label: 'Worked', minutes: (result) => result.worked, shown: hasFigures },
  { label: 'Overtime', minutes: (result) => result.overtime, shown: hasFigures, signed: true },
];

const UNITS = ['hh:mm', 'hh.h'];

export function gridHint(): HTMLParagraphElement {
  return h(
    'p',
    { class: 'grid-hint' },
    'Type times like 715 (= 7:15) or 7 (= 7:00); “.” is now. Arrow keys or Tab move between cells, Enter confirms and moves right, Esc discards the input.',
  );
}

/**
 * Keeps the header of each grid below the top bar: sticky if the grid fits the page width,
 * otherwise the grid scrolls sideways and the header is moved along with the page.
 */
export function placeGridHeaders(): void {
  const top = document.querySelector('.workspace-header-wrap')?.getBoundingClientRect().bottom ?? 0;
  const grids = [...document.querySelectorAll<HTMLElement>('.grid-wrap')].flatMap((wrap) => {
    const head = wrap.querySelector('thead');
    if (!head || wrap.offsetParent === null) return [];
    const fits = head.offsetWidth <= wrap.clientWidth;
    return [
      {
        wrap,
        head,
        fits,
        offset: fits
          ? 0
          : Math.min(top - wrap.getBoundingClientRect().top - wrap.clientTop, wrap.clientHeight - head.offsetHeight),
      },
    ];
  });
  for (const { wrap, head, fits, offset } of grids) {
    wrap.classList.toggle('fits', fits);
    head.style.transform = offset > 0 ? `translateY(${offset}px)` : '';
  }
}

addEventListener('scroll', placeGridHeaders, { passive: true });
addEventListener('resize', placeGridHeaders);

interface FigureCells {
  figure: Figure;
  time: HTMLTableCellElement;
  decimal: HTMLTableCellElement;
}

interface Row {
  date: string;
  tr: HTMLTableRowElement;
  dateCell: HTMLTableCellElement;
  dateNote: HTMLSpanElement;
  issueRow: HTMLTableRowElement;
  code: HTMLInputElement;
  times: HTMLInputElement[];
  note: HTMLInputElement;
  figures: FigureCells[];
  status: HTMLSpanElement;
  compensate: HTMLSpanElement;
  add: HTMLButtonElement;
  remove: HTMLButtonElement;
  /** Minutes of the time cells, In and Out alternating; `null` = empty. */
  pending: (number | null)[];
  /** Times are held in the row because they couldn't be saved. */
  held: boolean;
  message: Issue[];
  messageFor?: unknown;
  /** Rejected input per field. */
  rejected: Map<string, Issue>;
}

const inputsOf = (row: Row): HTMLInputElement[] => [row.code, ...row.times, row.note];

/** Sets the committed value; a field being typed in keeps its text. */
function setCommitted(input: HTMLInputElement, value: string): void {
  input.dataset.committed = value;
  if (input.dataset.editing !== 'true' && input.value !== value) input.value = value;
}

/** A rebuild keeps typed but uncommitted values, held times and rejected input with their errors. */
function carryOver(from: Row, to: Row): void {
  const byField = new Map(inputsOf(to).map((input) => [input.dataset.field ?? '', input]));
  for (const input of inputsOf(from)) {
    const target = byField.get(input.dataset.field ?? '');
    if (input.dataset.editing === 'true' && target) {
      target.value = input.value;
      target.dataset.editing = 'true';
    }
  }
  for (const [field, issue] of from.rejected) if (byField.has(field)) to.rejected.set(field, issue);
  to.held = from.held;
  to.message = from.message;
  to.messageFor = from.messageFor;
  if (from.held) to.pending = from.pending;
}

export class DayGrid {
  readonly element: HTMLDivElement;
  private readonly app: ChronosApp;
  private readonly dates: string[];
  private rows: Row[] = [];
  private pairs = MIN_PAIRS;
  private rebuilding = false;

  constructor(app: ChronosApp, from: string, to: string) {
    this.app = app;
    this.dates = dateRange(from, to);
    this.element = h('div', { class: 'grid-wrap' });
    this.element.addEventListener('keydown', (event) => this.onKeyDown(event));
    this.element.addEventListener('focusout', (event) => this.onFocusOut(event));
    this.element.addEventListener('input', (event) => {
      if (event.target instanceof HTMLInputElement) event.target.dataset.editing = 'true';
    });
    this.element.addEventListener('code-chosen', (event) => {
      const target = event.target;
      const row = target instanceof HTMLInputElement && this.rowOf(target);
      if (row) this.commit(row, target);
    });
    selectOnFocus(this.element);
    this.build();
  }

  private requiredPairs(): number {
    return Math.max(MIN_PAIRS, this.pairs, ...this.dates.map((date) => this.app.day(date)?.intervals.length ?? 0));
  }

  private build(): void {
    this.pairs = this.requiredPairs();
    const spanning = (content: string | HTMLElement, className: string | null = null): HTMLTableCellElement =>
      h('th', { scope: 'col', rowspan: 2, class: className }, content);
    const header = [
      h(
        'tr',
        null,
        spanning('Date'),
        spanning('Code', 'center'),
        Array.from({ length: this.pairs }, (_, pair) => [
          spanning(`In ${pair + 1}`, 'center'),
          spanning(`Out ${pair + 1}`, 'center'),
        ]),
        spanning(h('span', { class: 'visually-hidden' }, 'Add or remove a pair')),
        FIGURES.map((figure) => h('th', { scope: 'colgroup', colspan: UNITS.length, class: 'group' }, figure.label)),
        spanning('Note', 'group-start'),
        spanning(h('span', { class: 'visually-hidden' }, 'Actions')),
      ),
      h(
        'tr',
        null,
        FIGURES.map(() =>
          UNITS.map((unit, index) =>
            h(
              'th',
              { scope: 'col', class: index === 0 ? 'num group-start' : 'num decimal' },
              h('span', { class: 'unit' }, unit),
            ),
          ),
        ),
      ),
    ];
    const previous = new Map(this.rows.map((row) => [row.date, row]));
    this.rows = this.dates.map((date) => {
      const row = this.buildRow(date);
      const old = previous.get(date);
      if (old) carryOver(old, row);
      return row;
    });
    this.rebuilding = true;
    this.element.replaceChildren(
      h(
        'table',
        { class: 'day-grid' },
        h('thead', null, header),
        h(
          'tbody',
          null,
          this.rows.map((row) => [row.tr, row.issueRow]),
        ),
      ),
    );
    this.rebuilding = false;
    this.update();
    requestAnimationFrame(placeGridHeaders);
  }

  private buildRow(date: string): Row {
    const label = formatDateLong(date);
    const statusId = uniqueId('status');
    const textInput = (field: string, attributes: Record<string, unknown>): HTMLInputElement =>
      h('input', {
        type: 'text',
        autocomplete: 'off',
        spellcheck: false,
        'aria-describedby': statusId,
        dataset: { field },
        ...attributes,
      });
    const code = codeInput({
      'aria-label': `Code, ${label}`,
      'aria-describedby': statusId,
      dataset: { field: 'code' },
    });
    const times = Array.from({ length: this.pairs * 2 }, (_, index) =>
      textInput(`t${index}`, {
        class: 'time-input',
        size: 5,
        inputMode: 'numeric',
        'aria-label': `${index % 2 === 0 ? 'In' : 'Out'} ${Math.floor(index / 2) + 1}, ${label}`,
      }),
    );
    const note = textInput('note', { class: 'note-input', maxLength: 500, 'aria-label': `Note, ${label}` });
    const figures = FIGURES.map((figure) => ({
      figure,
      time: h('td', { class: 'num group-start' }),
      decimal: h('td', { class: 'num decimal' }),
    }));
    const status = h('span', { id: statusId, class: 'status' });
    const compensate = h(
      'span',
      { class: 'issue-question', hidden: true },
      'Was this a day off to reduce overtime? ',
      h(
        'button',
        {
          type: 'button',
          class: 'issue-fix',
          'aria-label': `Yes, ${label} was a day off to reduce overtime`,
          onclick: () => this.compensate(row),
        },
        'Yes',
      ),
    );
    const add = h(
      'button',
      {
        type: 'button',
        class: 'workspace-icon',
        'aria-label': `Add a pair, ${label}`,
        onclick: () => this.addPair(row),
      },
      icon('plus'),
    );
    const remove = h(
      'button',
      {
        type: 'button',
        class: 'workspace-icon',
        'aria-label': `Remove the last pair, ${label}`,
        onclick: () => this.removePair(row),
      },
      icon('minus'),
    );
    const dateNote = h('span', { class: 'visually-hidden' });
    const dateCell = h(
      'th',
      { scope: 'row', class: 'date-cell' },
      h('span', { class: 'weekday' }, label.slice(0, 4)),
      label.slice(4),
      dateNote,
    );
    const row: Row = {
      date,
      tr: h('tr'),
      dateCell,
      dateNote,
      issueRow: h('tr'),
      code,
      times,
      note,
      figures,
      status,
      compensate,
      add,
      remove,
      pending: [],
      held: false,
      message: [],
      rejected: new Map(),
    };
    const clear = h(
      'button',
      {
        type: 'button',
        class: 'workspace-icon danger',
        title: 'Clear the day',
        'aria-label': `Clear ${label}`,
        onclick: () => this.clear(row),
      },
      icon('clear'),
    );
    row.tr = h(
      'tr',
      { dataset: { date } },
      dateCell,
      h('td', { class: 'center' }, code),
      times.map((input) => h('td', { class: 'center' }, input)),
      h('td', { class: 'pair-actions' }, add, remove),
      figures.map(({ time, decimal }) => [time, decimal]),
      h('td', { class: 'note-cell group-start' }, note),
      h('td', { class: 'actions' }, clear),
    );
    const columns = 1 + this.pairs * 2 + 1 + FIGURES.length * UNITS.length + 2;
    row.issueRow = h(
      'tr',
      { class: 'issue-row', hidden: true },
      h('td', { class: 'date-cell' }),
      h('td', { colspan: columns }, status, compensate),
    );
    return row;
  }

  /** Recalculates every row; rebuilds the grid if a day needs more pairs. */
  update(): void {
    if (this.requiredPairs() > this.pairs) {
      const active = document.activeElement as HTMLElement | null;
      const date = active?.closest('tr')?.dataset.date;
      const field = active?.dataset.field;
      this.build();
      if (date && field) this.focus(date, field);
      return;
    }
    const clock = this.app.clock();
    for (const row of this.rows) this.syncRow(row, clock);
    this.syncRemove();
  }

  private syncRemove(): void {
    const last = this.pairs - 1;
    const used = this.rows.some(
      (row) => (row.pending[last * 2] ?? null) !== null || (row.pending[last * 2 + 1] ?? null) !== null,
    );
    const title =
      this.pairs <= MIN_PAIRS
        ? `At least ${MIN_PAIRS} pairs are shown`
        : used
          ? `Pair ${this.pairs} has times on some days`
          : 'Remove the last check-in/out pair';
    for (const row of this.rows) {
      row.remove.disabled = this.pairs <= MIN_PAIRS || used;
      row.remove.title = title;
    }
  }

  private syncRow(row: Row, clock: Clock): void {
    const day = this.app.day(row.date);
    const result = this.app.evaluate(row.date);
    if (!row.held && row.messageFor !== day) row.message = [];
    if (!row.held) {
      row.pending = Array.from({ length: this.pairs * 2 }, () => null);
      (day?.intervals ?? []).forEach((interval, index) => {
        const { start, end } = intervalMinutes(interval, row.date);
        row.pending[index * 2] = start;
        row.pending[index * 2 + 1] = end;
      });
    }
    row.times.forEach((input, index) => {
      const minutes = row.pending[index] ?? null;
      setCommitted(input, minutes === null ? '' : formatHhMm(minutes));
    });
    const emptyPair = Array.from({ length: this.pairs }, (_, pair) => pair).some(
      (pair) => (row.pending[pair * 2] ?? null) === null && (row.pending[pair * 2 + 1] ?? null) === null,
    );
    row.add.disabled = emptyPair;
    row.add.title = emptyPair ? 'Fill the empty check-in/out pair first' : 'Add a check-in/out pair';
    setCommitted(row.code, day?.code ?? '');
    setCommitted(row.note, day?.note ?? '');
    row.code.title = day?.code ? reportingType(day.code).label : '';

    for (const { figure, time, decimal } of row.figures) {
      const minutes = figure.minutes(result);
      const shown = figure.shown(result);
      time.textContent = shown ? formatDuration(minutes, figure.signed) : '';
      decimal.textContent = shown ? formatDecimalHours(minutes, '.', figure.signed) : '';
      for (const cell of [time, decimal]) cell.classList.toggle('negative', minutes < 0);
    }

    const issues = [
      ...row.rejected.values(),
      ...row.message,
      ...this.app
        .issues(row.date, clock, result.worked)
        .filter((issue) => !row.message.some((shown) => shown.code === issue.code)),
    ];
    row.status.textContent = issues.map((issue) => issue.message).join(' ');
    row.status.className = `status ${hasErrors(issues) ? 'error' : issues.length ? 'warning' : ''}`;
    row.issueRow.hidden = issues.length === 0;
    row.compensate.hidden = !(day?.code === 'w' && issues.some((issue) => issue.code === 'times-missing'));
    for (const input of inputsOf(row)) input.removeAttribute('aria-invalid');
    for (const issue of issues.filter((item) => item.severity === 'error')) {
      const inputs =
        issue.field === 'code'
          ? [row.code]
          : issue.field === 'note'
            ? [row.note]
            : issue.interval === undefined
              ? []
              : [row.times[issue.interval * 2 + (issue.field === 'out' ? 1 : 0)]];
      for (const input of inputs) input?.setAttribute('aria-invalid', 'true');
    }

    const category = result.code ? reportingType(result.code).category : 'none';
    const today = row.date === clock.today;
    row.dateNote.textContent = [today ? ', today' : '', result.employed ? '' : ', outside the employment period'].join(
      '',
    );
    if (today) row.dateCell.setAttribute('aria-current', 'date');
    else row.dateCell.removeAttribute('aria-current');
    row.tr.className = [
      `cat-${category}`,
      result.workingDay && result.code !== 'p' ? '' : 'day-off',
      result.employed ? '' : 'not-employed',
      today ? 'today' : '',
      issues.length === 0 ? '' : hasErrors(issues) ? 'has-error' : 'has-warning',
    ]
      .filter(Boolean)
      .join(' ');
    row.issueRow.className = `issue-row ${row.tr.className}`;
  }

  private resync(row: Row): void {
    this.syncRow(row, this.app.clock());
    this.syncRemove();
  }

  /** Shows issues of a refused check-in/out in the row of `date`. */
  showIssues(date: string, issues: Issue[]): void {
    const row = this.rows.find((item) => item.date === date);
    if (!row) return;
    row.held = false;
    row.message = issues;
    row.messageFor = this.app.day(date);
    this.resync(row);
  }

  private rowOf(input: HTMLElement): Row | undefined {
    const date = input.closest('tr')?.dataset.date;
    return this.rows.find((row) => row.date === date);
  }

  private focus(date: string, field: string): void {
    const row = this.rows.find((item) => item.date === date);
    const input = row && inputsOf(row).find((item) => item.dataset.field === field);
    input?.focus();
    input?.select();
  }

  private onKeyDown(event: KeyboardEvent): void {
    const input = event.target;
    if (
      (event.defaultPrevented && event.key !== 'Escape') ||
      !(input instanceof HTMLInputElement) ||
      !input.dataset.field
    ) {
      return;
    }
    const row = this.rowOf(input);
    if (!row) return;
    if (event.key === 'Escape') {
      delete input.dataset.editing;
      input.value = input.dataset.committed ?? '';
      row.message = [];
      row.rejected.delete(input.dataset.field);
      row.held = false;
      this.resync(row);
      event.preventDefault();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (input.dataset.editing !== 'true') return;
      this.commit(row, input);
      if (input.getAttribute('aria-invalid') !== 'true') this.moveSideways(row, input, true);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = this.rows[this.rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)];
      if (next) this.focus(next.date, input.dataset.field);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const forward = event.key === 'ArrowRight';
      const { selectionStart, selectionEnd, value } = input;
      const allSelected = selectionStart === 0 && selectionEnd === value.length;
      const atEdge = selectionStart === selectionEnd && selectionStart === (forward ? value.length : 0);
      if (!allSelected && !atEdge) return;
      if (this.moveSideways(row, input, forward)) event.preventDefault();
    }
  }

  private moveSideways(row: Row, input: HTMLInputElement, forward: boolean): boolean {
    const inputs = inputsOf(row);
    const next = inputs[inputs.indexOf(input) + (forward ? 1 : -1)];
    if (!next) return false;
    next.focus();
    next.select();
    return true;
  }

  private onFocusOut(event: FocusEvent): void {
    const input = event.target;
    if (this.rebuilding || !(input instanceof HTMLInputElement) || !input.dataset.field) return;
    const row = this.rowOf(input);
    if (row && (input.value !== (input.dataset.committed ?? '') || row.rejected.has(input.dataset.field))) {
      this.commit(row, input);
    }
  }

  private commit(row: Row, input: HTMLInputElement): void {
    delete input.dataset.editing;
    const field = input.dataset.field ?? '';
    const wasRejected = row.rejected.delete(field);
    if (input.value === (input.dataset.committed ?? '') && !row.held) {
      if (wasRejected) this.resync(row);
      return;
    }
    row.message = [];
    if (field === 'code') this.commitCode(row, input);
    else if (field === 'note') this.show(row, this.app.saveDay(row.date, { note: input.value }));
    else this.commitTime(row, input, Number(field.slice(1)));
  }

  private commitCode(row: Row, input: HTMLInputElement): void {
    const code = input.value.trim().toLowerCase();
    if (code !== '' && !isReportingTypeCode(code)) {
      this.reject(row, input, `“${input.value.trim()}” isn't a reporting type. Pick one from the list.`);
      return;
    }
    this.show(row, this.app.saveDay(row.date, { code: code === '' ? null : code }));
  }

  private commitTime(row: Row, input: HTMLInputElement, index: number): void {
    const parsed = parseTimeInput(input.value, { end: index % 2 === 1, now: new Date() });
    if (!parsed.ok) {
      this.reject(row, input, parsed.error);
      return;
    }
    row.pending[index] = parsed.minutes;
    input.value = parsed.minutes === null ? '' : formatHhMm(parsed.minutes);
    input.dataset.committed = input.value;
    const intervals = [];
    for (let pair = 0; pair < this.pairs; pair += 1) {
      const start = row.pending[pair * 2] ?? null;
      const end = row.pending[pair * 2 + 1] ?? null;
      if (start === null && end === null) continue;
      if (start === null) {
        row.held = true;
        row.message = [
          {
            severity: 'error',
            code: 'in-missing',
            field: 'in',
            interval: pair,
            message: `Enter check-in ${pair + 1} first.`,
          },
        ];
        this.resync(row);
        return;
      }
      intervals.push(intervalAt(row.date, start, end));
    }
    this.show(row, this.app.saveDay(row.date, { intervals }));
  }

  private reject(row: Row, input: HTMLInputElement, message: string): void {
    const field = input.dataset.field ?? '';
    const index = Number(field.slice(1));
    const target: Pick<Issue, 'field' | 'interval'> =
      field === 'code' || field === 'note'
        ? { field }
        : { field: index % 2 === 0 ? 'in' : 'out', interval: Math.floor(index / 2) };
    row.rejected.set(field, { severity: 'error', code: 'input', message, ...target });
    input.dataset.editing = 'true';
    this.resync(row);
  }

  private show(row: Row, issues: Issue[]): void {
    row.held = hasErrors(issues);
    row.message = row.held ? issues.filter((issue) => issue.severity === 'error') : [];
    this.resync(row);
  }

  private addPair(row: Row): void {
    this.pairs += 1;
    this.build();
    this.focus(row.date, `t${(this.pairs - 1) * 2}`);
  }

  private removePair(row: Row): void {
    this.pairs -= 1;
    this.build();
    this.focus(row.date, `t${this.pairs * 2 - 1}`);
  }

  private compensate(row: Row): void {
    row.held = false;
    row.message = [];
    this.show(row, this.app.saveDay(row.date, { code: 'c' }));
    row.code.focus();
  }

  private clear(row: Row): void {
    if (!window.confirm(`Clear ${formatDateLong(row.date)}? Code, times and note are removed.`)) return;
    row.held = false;
    row.message = [];
    this.show(row, this.app.clearDay(row.date));
  }
}
