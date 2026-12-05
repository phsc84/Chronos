/** Dialog that sets one reporting type for a date range (F5, §17.7). */
import { firstValidFrom } from '../../domain/calculations.ts';
import { formatDateLong, formatDateShort, plural } from '../../domain/format.ts';
import { isReportingTypeCode } from '../../domain/reportingTypes.ts';
import { isDate, monthRange, yearOf } from '../../domain/time.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { h, replace } from '../dom.ts';
import { icon } from '../icons.ts';
import { codeInput } from './CodeSelect.ts';
import { field } from './Form.ts';
import { showToast } from './Notice.ts';

export function openRangeDialog(app: ChronosApp, initial: { from: string; to: string }): void {
  const range = app.navigationRange();
  const firstTarget = firstValidFrom(app.profile) ?? '';
  const min = `${range.first}-01` > firstTarget ? `${range.first}-01` : firstTarget;
  const max = monthRange(yearOf(range.last), Number(range.last.slice(5, 7))).to;
  const from = h('input', { type: 'date', required: true, value: initial.from, min, max });
  const to = h('input', { type: 'date', required: true, value: initial.to, min, max });
  const code = codeInput({ required: true, value: 'v' });
  const typedCode = (): string => code.value.trim().toLowerCase();
  const conflictsBox = h('div', { class: 'range-conflicts' });
  const message = h('p', { class: 'form-message', role: 'status' });
  const choices = new Map<string, HTMLInputElement>();
  const validRange = (): boolean =>
    isDate(from.value) && isDate(to.value) && from.value <= to.value && from.value >= min && to.value <= max;
  const chosen = (): Set<string> => new Set([...choices].filter(([, box]) => box.checked).map(([date]) => date));

  /** Lists the working days and conflicts; ticked conflicts stay ticked while the range changes. */
  const refresh = (): void => {
    const ticked = chosen();
    choices.clear();
    message.textContent = '';
    const value = typedCode();
    if (!validRange() || !isReportingTypeCode(value)) {
      replace(conflictsBox);
      return;
    }
    const plan = app.planRange(from.value, to.value, value);
    const count = h(
      'p',
      null,
      `${plural(plan.dates.length, 'working day')} in the range. Non-working days are skipped.`,
    );
    if (plan.conflicts.length === 0) {
      replace(conflictsBox, count);
      return;
    }
    replace(
      conflictsBox,
      count,
      h(
        'p',
        null,
        'These days already have times or a different code. Select the ones to overwrite; the others are skipped.',
      ),
      h(
        'ul',
        { class: 'plain-list' },
        plan.conflicts.map((conflict) => {
          const box = h('input', { type: 'checkbox', checked: ticked.has(conflict.date) });
          choices.set(conflict.date, box);
          const details = [conflict.code ? `code ${conflict.code}` : null, conflict.hasTimes ? 'has times' : null]
            .filter(Boolean)
            .join(', ');
          return h('li', null, h('label', null, box, ` ${formatDateLong(conflict.date)} (${details})`));
        }),
      ),
    );
  };
  for (const input of [from, to]) input.addEventListener('change', refresh);
  code.addEventListener('input', refresh);

  const dialog: HTMLDialogElement = h(
    'dialog',
    { class: 'workspace-dialog', 'aria-labelledby': 'range-title' },
    h(
      'form',
      {
        method: 'dialog',
        novalidate: true,
        onsubmit: (event: SubmitEvent) => {
          if (!(event.submitter instanceof HTMLButtonElement) || event.submitter.value !== 'apply') return;
          event.preventDefault();
          const value = typedCode();
          if (!isReportingTypeCode(value)) {
            message.textContent = 'Pick a reporting type from the list.';
            return;
          }
          if (!validRange()) {
            message.textContent = `Enter a valid range (from ≤ to) between ${formatDateShort(min)} and ${formatDateShort(max)}.`;
            return;
          }
          const changed = app.applyRange(from.value, to.value, value, chosen());
          dialog.close();
          dialog.remove();
          showToast({ tone: 'success', text: `${plural(changed.length, 'day')} set to “${value}”.` });
        },
      },
      h(
        'div',
        { class: 'workspace-dialog-head' },
        h(
          'div',
          null,
          h('p', { class: 'workspace-eyebrow' }, 'Report times'),
          h('h2', { id: 'range-title' }, 'Set a date range'),
        ),
        h(
          'button',
          { type: 'button', class: 'workspace-icon', 'aria-label': 'Close', onclick: () => dialog.close() },
          icon('clear'),
        ),
      ),
      h(
        'div',
        { class: 'dialog-body' },
        h('div', { class: 'form-row' }, field('From', from), field('To', to), field('Code', code)),
        conflictsBox,
        message,
      ),
      h(
        'div',
        { class: 'dialog-actions dialog-footer' },
        h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'),
        h('button', { type: 'submit', value: 'apply', class: 'primary' }, 'Apply'),
      ),
    ),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  refresh();
  dialog.showModal();
  from.focus();
}
