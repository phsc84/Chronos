/** Profile maintenance (F7): saved field by field, validated as a whole. */
import type { Profile } from '../../domain/model.ts';
import { weekTarget } from '../../domain/calculations.ts';
import { fullYear } from '../../domain/days.ts';
import { formatDateShort, formatDuration, plural, WEEKDAYS } from '../../domain/format.ts';
import { compareProfiles } from '../../domain/merge.ts';
import { addDays, formatDate, formatHhMm, parseDate, yearOf } from '../../domain/time.ts';
import { parseTimeInput } from '../../domain/timeInput.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { field, parseNumber } from '../components/Form.ts';
import { dismissToast, showToast } from '../components/Notice.ts';
import { pageHead } from '../components/PageHead.ts';
import { h, replace, selectOnFocus } from '../dom.ts';
import { icon } from '../icons.ts';
import type { View } from './View.ts';

const ERROR_TOAST = 'profile-error';
const OUTSIDE_TOAST = 'profile-outside';

/** Sections whose fields are named in the profile messages by another key. */
const SECTION_OF: Record<string, string> = { displayName: 'person', birthDate: 'person', userId: 'person' };

const LABELS: [RegExp, string][] = [
  [/\bdisplayName\b/g, 'Name'],
  [/\bbirthDate\b/g, 'Birth date'],
  [/\bschedule\b/g, 'Working hours'],
  [/\bvalidFrom\b/g, 'Valid from'],
  [/\bpercentage\b/g, 'Employment %'],
  [/\bvacationEntitlement\b/g, 'Vacation entitlement'],
  [/\bfromAge\b/g, 'From age'],
  [/\bemploymentStart\b/g, 'First workday'],
  [/\bemploymentEnd\b/g, 'Last workday'],
  [/\bopeningBalance\b/g, 'Opening balance'],
  [/\basOf\b/g, 'As of'],
  [/\bvacationDays\b/g, 'Vacation days'],
];

/** Replaces the field names by their labels, capitalised. */
function labelled(message: string): string {
  const text = LABELS.reduce((result, [pattern, label]) => result.replace(pattern, label), message);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Sorts a list in place; true if the order changed. */
function sortBy<T>(list: T[], key: (item: T) => string | number): boolean {
  const before = [...list];
  list.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return list.some((item, index) => item !== before[index]);
}

/** Lists sorted when the focus leaves their section. */
const SORTERS: Record<string, (profile: Profile) => boolean> = {
  schedule: (profile) => sortBy(profile.schedule, (entry) => entry.validFrom || '\uffff'),
  vacationEntitlement: (profile) =>
    sortBy(profile.vacationEntitlement, (bracket) => (Number.isFinite(bracket.fromAge) ? bracket.fromAge : Infinity)),
};

interface ListColumn<T> {
  label: string;
  type: 'text' | 'date' | 'number' | 'year' | 'time' | 'output';
  get(item: T): string;
  set?(item: T, value: string): void;
  step?: string;
  width?: 'short' | 'wide';
}

function weekdayColumn(index: number): ListColumn<Profile['schedule'][number]> {
  return {
    label: WEEKDAYS[index] ?? '',
    type: 'time',
    get: (entry) => entry.days[index] ?? '',
    set: (entry, value) => {
      const parsed = parseTimeInput(value, { end: true });
      entry.days[index] = parsed.ok ? (parsed.minutes ? formatHhMm(parsed.minutes) : null) : value.trim();
    },
  };
}

export class ProfileView implements View {
  readonly element: HTMLElement;
  private readonly app: ChronosApp;
  private readonly form = h('form', { novalidate: true });
  private outside: string[];
  private draft: Profile;
  /** The saved profile the draft was taken from. */
  private shown: Profile;
  private dirty = false;
  /** The last save was refused. */
  private failed = false;
  private saving = false;
  private readonly lists = new Map<string, () => void>();

  constructor(app: ChronosApp) {
    this.app = app;
    this.shown = app.profile;
    this.outside = app.daysOutsideEmployment();
    this.draft = this.copy(app.profile);
    this.form.addEventListener('input', () => {
      this.dirty = true;
    });
    this.form.addEventListener('change', (event) => {
      this.dirty = true;
      if (event.target instanceof HTMLInputElement && event.target.type === 'checkbox') this.save();
    });
    this.form.addEventListener('focusout', (event) => {
      const next = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      for (const [key, sort] of Object.entries(SORTERS)) {
        const section = this.form.querySelector(`[data-key="${key}"]`);
        if (
          event.target instanceof Node &&
          section?.contains(event.target) &&
          !section.contains(next) &&
          sort(this.draft)
        ) {
          this.lists.get(key)?.();
        }
      }
      if (this.dirty) this.save();
    });
    this.form.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
      event.preventDefault();
      event.target.dispatchEvent(new Event('change', { bubbles: true }));
      this.save();
    });
    this.form.addEventListener('submit', (event) => event.preventDefault());
    selectOnFocus(this.form);
    this.element = pageHead(
      {
        eyebrow: 'Master data',
        title: 'Profile',
        description:
          'Name, working hours, vacation rules and employment periods. A change is saved when you leave its field and recalculates all views.',
      },
      this.form,
    );
    this.render();
  }

  /** Takes over a changed profile unless the form is being saved or holds unsaved changes. */
  update(): void {
    if (this.saving || this.app.profile === this.shown) return;
    if (this.dirty && compareProfiles(this.shown, this.draft).differences.length > 0) return;
    this.dirty = false;
    this.shown = this.app.profile;
    this.draft = this.copy(this.app.profile);
    this.renderKeepingFocus();
  }

  /** Returns to the saved profile after a refused save. */
  discard(): boolean {
    if (!this.failed) return false;
    this.dirty = false;
    this.failed = false;
    this.shown = this.app.profile;
    this.draft = this.copy(this.app.profile);
    dismissToast(ERROR_TOAST);
    this.renderKeepingFocus();
    return true;
  }

  unsaved(): boolean {
    return this.dirty;
  }

  destroy(): void {
    dismissToast(ERROR_TOAST);
  }

  private copy(profile: Profile): Profile {
    const draft = structuredClone(profile);
    for (const sort of Object.values(SORTERS)) sort(draft);
    return draft;
  }

  private renderKeepingFocus(): void {
    const controls = [...this.form.querySelectorAll<HTMLElement>('input, button')];
    const index = document.activeElement ? controls.indexOf(document.activeElement as HTMLElement) : -1;
    this.render();
    if (index >= 0) this.form.querySelectorAll<HTMLElement>('input, button')[index]?.focus();
  }

  private save(): void {
    this.saving = true;
    const problems = this.app.saveProfile(this.draft);
    this.saving = false;
    const details = this.markErrors(problems);
    this.failed = problems.length > 0;
    if (problems.length > 0) {
      this.dirty = true;
      showToast({ tone: 'error', key: ERROR_TOAST, text: 'Profile not saved: correct the marked fields.', details });
      return;
    }
    this.dirty = false;
    this.shown = this.app.profile;
    this.markCommitted();
    dismissToast(ERROR_TOAST);
    const outside = this.app.daysOutsideEmployment();
    if (outside.join() !== this.outside.join()) {
      const dates = `${outside.slice(0, 10).map(formatDateShort).join(', ')}${outside.length > 10 ? ' …' : ''}`;
      if (outside.length) {
        showToast({
          tone: 'warning',
          key: OUTSIDE_TOAST,
          text: `${plural(outside.length, 'day')} with entries lie outside the employment period and don’t count: ${dates}`,
        });
      } else {
        dismissToast(OUTSIDE_TOAST);
      }
    }
    this.outside = outside;
  }

  /** Marks the fields of the problems and names each problem by section and row. */
  private markErrors(problems: string[]): string[] {
    for (const element of this.form.querySelectorAll('[aria-invalid]')) element.removeAttribute('aria-invalid');
    return problems.map((problem) => {
      const [prefix = '', key = '', row, colon] = /^(\w+)(?:\[(\d+)\])?(:)?/.exec(problem) ?? [];
      const section = this.form.querySelector(`[data-key="${SECTION_OF[key] ?? key}"]`);
      const inputs =
        row === undefined
          ? section?.querySelectorAll(`input[data-prop="${key}"]`)
          : section?.querySelectorAll(`tr[data-index="${row}"] input`);
      for (const input of inputs ?? []) input.setAttribute('aria-invalid', 'true');
      const legend = section?.querySelector('legend')?.textContent ?? '';
      if (row !== undefined || colon) {
        const where = row === undefined ? legend : `${legend}, row ${Number(row) + 1}`;
        return `${where}: ${labelled(problem.slice(prefix.length).replace(/^[.:]?\s*/, ''))}`;
      }
      const text = labelled(problem);
      return !legend || text.toLowerCase().startsWith(legend.toLowerCase()) ? text : `${legend}: ${text}`;
    });
  }

  /** The committed values let Ctrl+Z tell saved fields from typed ones. */
  private markCommitted(): void {
    for (const input of this.form.querySelectorAll('input')) {
      input.dataset.field = 'profile';
      input.dataset.committed = input.value;
    }
  }

  private list<T>(
    key: string,
    title: string,
    items: T[],
    columns: ListColumn<T>[],
    create: () => T,
    hint?: string,
  ): HTMLFieldSetElement {
    const fieldset = h('fieldset', { class: 'list-editor', dataset: { key } });
    const render = (): void => {
      replace(
        fieldset,
        h('legend', null, title),
        hint ? h('p', { class: 'hint' }, hint) : null,
        h(
          'table',
          { class: 'data-table compact' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              columns.map((column) =>
                h('th', { scope: 'col', class: column.type === 'text' ? null : 'center' }, column.label),
              ),
              h('th', null, h('span', { class: 'visually-hidden' }, 'Remove')),
            ),
          ),
          h(
            'tbody',
            null,
            items.map((item, index) => {
              const outputs = new Map<ListColumn<T>, HTMLTableCellElement>();
              return h(
                'tr',
                { dataset: { index: String(index) } },
                columns.map((column) => {
                  if (column.type === 'output') {
                    const cell = h('td', { class: 'center output' }, column.get(item));
                    outputs.set(column, cell);
                    return cell;
                  }
                  const kind =
                    column.type === 'year'
                      ? { type: 'text', inputMode: 'numeric', maxLength: 4, size: 4 }
                      : column.type === 'time'
                        ? { type: 'text', inputMode: 'numeric', size: 5, class: 'time-input' }
                        : { type: column.type };
                  const input = h('input', {
                    class: column.width ? `input-${column.width}` : null,
                    ...kind,
                    value: column.get(item),
                    step: column.step,
                    'aria-label': `${column.label}, row ${index + 1}`,
                    onchange: () => {
                      column.set?.(item, input.value);
                      if (column.type === 'time') input.value = column.get(item);
                      for (const [output, cell] of outputs) cell.textContent = output.get(item);
                    },
                  });
                  return h('td', { class: column.type === 'text' ? null : 'center' }, input);
                }),
                h(
                  'td',
                  null,
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'workspace-icon danger',
                      title: 'Remove',
                      'aria-label': `Remove row ${index + 1}`,
                      onclick: () => {
                        items.splice(index, 1);
                        render();
                        this.save();
                      },
                    },
                    icon('clear'),
                  ),
                ),
              );
            }),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              items.push(create());
              render();
              this.save();
              fieldset.querySelector<HTMLInputElement>('tbody tr:last-child input')?.focus();
            },
          },
          icon('plus'),
          'Add',
        ),
      );
    };
    render();
    this.lists.set(key, render);
    return fieldset;
  }

  private render(): void {
    const draft = this.draft;
    const thisYear = yearOf(this.app.clock().today);
    draft.additionalVacation ??= [];
    const additional = draft.additionalVacation;
    const input = (
      label: string,
      value: string,
      set: (value: string) => void,
      type = 'text',
      width?: 'short',
      prop?: string,
    ): HTMLLabelElement => {
      const element = h('input', {
        type,
        class: width ? `input-${width}` : null,
        value,
        dataset: prop ? { prop } : undefined,
        onchange: () => set(element.value),
      });
      return field(label, element);
    };
    const opening = draft.openingBalance;
    const openingBox = h('input', {
      type: 'checkbox',
      checked: opening !== undefined,
      onchange: () => {
        if (openingBox.checked)
          draft.openingBalance = { asOf: formatDate(thisYear, 1, 1), overtime: '00:00', vacationDays: 0 };
        else delete draft.openingBalance;
        this.render();
      },
    });
    replace(
      this.form,
      h(
        'fieldset',
        { dataset: { key: 'person' } },
        h('legend', null, 'Person'),
        field('User ID', h('input', { type: 'text', value: draft.userId, readOnly: true })),
        input(
          'Name',
          draft.displayName,
          (value) => (draft.displayName = value.trim()),
          'text',
          undefined,
          'displayName',
        ),
        input('Birth date', draft.birthDate, (value) => (draft.birthDate = value), 'date', undefined, 'birthDate'),
      ),
      this.list(
        'schedule',
        'Working hours',
        draft.schedule,
        [
          {
            label: 'Valid from',
            type: 'date',
            get: (entry) => entry.validFrom,
            set: (entry, value) => (entry.validFrom = value),
          },
          ...WEEKDAYS.map((_, index) => weekdayColumn(index)),
          { label: 'Week', type: 'output', get: (entry) => formatDuration(weekTarget(entry)) },
          {
            label: 'Employment %',
            type: 'number',
            step: 'any',
            width: 'short',
            get: (entry) => String(entry.percentage),
            set: (entry, value) => (entry.percentage = parseNumber(value)),
          },
        ],
        () => {
          const last = draft.schedule.at(-1);
          const { year, month } = parseDate(this.app.clock().today);
          let validFrom = month === 12 ? formatDate(year + 1, 1, 1) : formatDate(year, month + 1, 1);
          if (last && validFrom <= last.validFrom) validFrom = addDays(last.validFrom, 1);
          return {
            validFrom,
            days: [...(last?.days ?? ['08:24', '08:24', '08:24', '08:24', '08:24', null, null])],
            percentage: last?.percentage ?? 100,
          };
        },
        'Hours per weekday, empty on days off; the row valid on a date applies. 100 % is full time: the level scales the vacation entitlement, and vacation on a shorter day counts in proportion to its hours.',
      ),
      this.list(
        'vacationEntitlement',
        'Vacation entitlement',
        draft.vacationEntitlement,
        [
          {
            label: 'From age',
            type: 'number',
            step: '1',
            get: (bracket) => String(bracket.fromAge),
            set: (bracket, value) => (bracket.fromAge = parseNumber(value)),
          },
          {
            label: 'Days per year',
            type: 'number',
            step: '0.5',
            get: (bracket) => String(bracket.days),
            set: (bracket, value) => (bracket.days = parseNumber(value)),
          },
        ],
        () => {
          const last = draft.vacationEntitlement.at(-1);
          return last && Number.isFinite(last.fromAge)
            ? { fromAge: last.fromAge + 10, days: last.days }
            : { fromAge: 0, days: 25 };
        },
        'Days for full time (100 %). Chronos scales them by the employment level of the working hours.',
      ),
      this.list(
        'additionalVacation',
        'Additional vacation',
        additional,
        [
          {
            label: 'Year',
            type: 'year',
            get: (entry) => String(entry.year),
            set: (entry, value) => (entry.year = parseNumber(value)),
          },
          {
            label: 'Days',
            type: 'number',
            step: '0.5',
            get: (entry) => String(entry.days),
            set: (entry, value) => (entry.days = parseNumber(value)),
          },
          {
            label: 'Remark',
            type: 'text',
            width: 'wide',
            get: (entry) => entry.remark ?? '',
            set: (entry, value) => (entry.remark = value),
          },
        ],
        () => ({ year: thisYear, days: 1, remark: '' }),
      ),
      this.list(
        'years',
        'Employment period per year',
        draft.years,
        [
          {
            label: 'Year',
            type: 'year',
            get: (entry) => String(entry.year),
            set: (entry, value) => (entry.year = parseNumber(value)),
          },
          {
            label: 'First workday',
            type: 'date',
            get: (entry) => entry.employmentStart,
            set: (entry, value) => (entry.employmentStart = value),
          },
          {
            label: 'Last workday',
            type: 'date',
            get: (entry) => entry.employmentEnd,
            set: (entry, value) => (entry.employmentEnd = value),
          },
        ],
        () => fullYear(Math.max(thisYear - 1, ...draft.years.map((entry) => entry.year)) + 1),
      ),
      h(
        'fieldset',
        { dataset: { key: 'openingBalance' } },
        h('legend', null, 'Opening balance'),
        h('label', { class: 'inline' }, openingBox, ' Balances from before Chronos'),
        opening
          ? h(
              'div',
              { class: 'form-row' },
              input('As of', opening.asOf, (value) => (opening.asOf = value), 'date', undefined, 'openingBalance'),
              input(
                'Overtime (HH:MM, may be negative)',
                opening.overtime,
                (value) => (opening.overtime = value.trim()),
                'text',
                'short',
                'openingBalance',
              ),
              input(
                'Vacation days',
                String(opening.vacationDays),
                (value) => (opening.vacationDays = parseNumber(value)),
                'number',
                undefined,
                'openingBalance',
              ),
            )
          : null,
      ),
    );
    this.markCommitted();
  }
}
