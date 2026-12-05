/** Import summary and the import card (F11, §17.7). */
import type { Profile } from '../../domain/model.ts';
import {
  errorMessage,
  formatDateShort,
  formatDays,
  formatDuration,
  formatScheduleDays,
  plural,
} from '../../domain/format.ts';
import { canonicalJson } from '../../domain/merge.ts';
import { parseHhMm } from '../../domain/time.ts';
import { hasChanges, type ImportPlan } from '../../app/importPlan.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { busy, h, replace, type Child } from '../dom.ts';
import { fileButton, readFiles } from './Form.ts';
import { bulletList, notice, type Tone } from './Notice.ts';
import { dataTable } from './Table.ts';

const FIELD_LABELS: Record<string, string> = {
  displayName: 'Name',
  birthDate: 'Birth date',
  schedule: 'Working hours',
  vacationEntitlement: 'Vacation entitlement',
  additionalVacation: 'Additional vacation',
  years: 'Employment periods',
  openingBalance: 'Opening balance',
};

function profileValue(profile: Profile, key: string): string {
  switch (key) {
    case 'birthDate':
      return profile.birthDate ? formatDateShort(profile.birthDate) : '–';
    case 'schedule':
      return profile.schedule
        .map(
          (entry) =>
            `from ${formatDateShort(entry.validFrom)}: ${formatScheduleDays(entry.days)}, ${entry.percentage} %`,
        )
        .join('; ');
    case 'vacationEntitlement':
      return profile.vacationEntitlement
        .map((bracket) => `from age ${bracket.fromAge}: ${formatDays(bracket.days)}`)
        .join('; ');
    case 'additionalVacation':
      return (
        (profile.additionalVacation ?? [])
          .map((entry) => `${entry.year}: ${formatDays(entry.days)}${entry.remark ? ` (${entry.remark})` : ''}`)
          .join('; ') || 'none'
      );
    case 'years':
      return profile.years
        .map(
          (entry) => `${entry.year}: ${formatDateShort(entry.employmentStart)}–${formatDateShort(entry.employmentEnd)}`,
        )
        .join('; ');
    case 'openingBalance': {
      const opening = profile.openingBalance;
      return opening
        ? `as of ${formatDateShort(opening.asOf)}: overtime ${formatDuration(parseHhMm(opening.overtime) ?? 0)}, vacation ${formatDays(opening.vacationDays)} days`
        : 'none';
    }
    default: {
      const value = (profile as unknown as Record<string, unknown>)[key];
      return value === undefined ? '–' : typeof value === 'string' ? value : canonicalJson(value);
    }
  }
}

function differencesTable(yours: Profile, imported: Profile, keys: readonly string[]): HTMLTableElement {
  return dataTable(
    ['Field', 'Yours', 'Imported'],
    keys.map((key) =>
      h(
        'tr',
        null,
        h('th', { scope: 'row' }, FIELD_LABELS[key] ?? key),
        h('td', null, profileValue(yours, key)),
        h('td', null, profileValue(imported, key)),
      ),
    ),
  );
}

export function importSummary(plan: ImportPlan): HTMLDivElement {
  const counts = { added: 0, updated: 0, unchanged: 0, conflicts: 0 };
  for (const year of plan.years) {
    for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] += year.summary[key].length;
  }
  const profile = plan.profile;
  return h(
    'div',
    { class: 'import-summary' },
    h(
      'p',
      { class: 'summary-line' },
      `${counts.added} added, ${counts.updated} updated, ${counts.unchanged} unchanged, ${counts.conflicts} in conflict, ${plural(plan.rejected.length, 'file')} rejected.`,
    ),
    profile
      ? h(
          'div',
          null,
          h(
            'p',
            null,
            profile.incomingWins
              ? `The imported profile ${profile.conflict ? 'has the same time stamp as yours and wins the tie' : 'is newer'} and replaces yours.`
              : profile.differences.length
                ? `Profile: yours ${profile.conflict ? 'has the same time stamp and wins the tie' : 'is newer'} and is kept.`
                : 'Profile: identical, nothing to change.',
          ),
          profile.differences.length ? differencesTable(profile.existing, profile.incoming, profile.differences) : null,
        )
      : null,
    plan.years.length
      ? h(
          'ul',
          null,
          plan.years.map((year) =>
            h(
              'li',
              null,
              `${year.year} (${year.names.join(', ')}): ${year.summary.added.length} added, ${year.summary.updated.length} updated, ${year.summary.unchanged.length} unchanged`,
              year.summary.conflicts.length
                ? `, conflicts (same time stamp, different content; the larger content wins): ${year.summary.conflicts.map(formatDateShort).join(', ')}`
                : '',
            ),
          ),
        )
      : null,
    plan.rejected.length
      ? notice('error', 'Rejected files:', bulletList(plan.rejected.map((file) => `${file.name}: ${file.reason}`)))
      : null,
  );
}

export interface ImportFlow {
  /** Plans the import; called again by the action, so changes made meanwhile aren't overwritten. */
  plan(): ImportPlan | Promise<ImportPlan>;
  canApply(plan: ImportPlan): boolean;
  action: string;
  blocked: string;
  apply(plan: ImportPlan): Promise<string>;
  show(message: { tone: Tone; text: string } | undefined, ...content: Child[]): void;
}

/** The summary with the action button, or the blocked text. */
export async function importActions(flow: ImportFlow): Promise<Child[]> {
  const run = async (): Promise<void> => {
    try {
      const plan = await flow.plan();
      if (!flow.canApply(plan)) {
        flow.show(undefined, ...render(plan));
        return;
      }
      flow.show({ tone: 'success', text: await flow.apply(plan) }, importSummary(plan));
    } catch (error) {
      flow.show({ tone: 'error', text: errorMessage(error) });
    }
  };
  const render = (plan: ImportPlan): Child[] => [
    importSummary(plan),
    flow.canApply(plan)
      ? h('button', { type: 'button', class: 'primary', onclick: busy(run) }, flow.action)
      : h('p', null, flow.blocked),
  ];
  return render(await flow.plan());
}

/** The import card content of Settings. */
export function importPanel(app: ChronosApp): HTMLDivElement {
  const output = h('div');
  return h(
    'div',
    null,
    fileButton(
      { multiple: true, accept: '.json,.jsonl', 'aria-label': 'Data files to import' },
      output,
      async (picked) => {
        const { files, rejected } = await readFiles(picked);
        return importActions({
          plan: () => {
            const plan = app.prepareImport(files);
            plan.rejected.push(...rejected);
            return plan;
          },
          canApply: hasChanges,
          action: 'Apply import',
          blocked: 'Nothing to change.',
          apply: (plan) => {
            app.commitImport(plan);
            return Promise.resolve('Import applied.');
          },
          show: (message, ...content) => replace(output, message && notice(message.tone, message.text), content),
        });
      },
    ),
    output,
  );
}
