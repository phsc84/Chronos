/** Import validation and merge without writing (F11, §16.7). */
import type { Clock, DayRecord, Profile, ValidationOptions } from '../domain/model.ts';
import { errorMessage } from '../domain/format.ts';
import { compareProfiles, mergeDays, type MergeSummary, type ProfileComparison } from '../domain/merge.ts';
import { dayIssues } from '../domain/validation.ts';
import { isDataFileName, parseProfile, parseYear } from '../storage/serialization.ts';

export interface ImportFile {
  name: string;
  text: string;
}

export interface RejectedFile {
  name: string;
  reason: string;
}

export interface ProfilePlan extends ProfileComparison {
  incoming: Profile;
  existing: Profile;
}

export interface YearPlan {
  year: number;
  names: string[];
  /** The merged days. */
  days: DayRecord[];
  summary: MergeSummary;
  changed: boolean;
}

export interface ImportPlan {
  profile?: ProfilePlan;
  years: YearPlan[];
  rejected: RejectedFile[];
}

export interface ImportContext {
  profile: Profile;
  clock: Clock;
  options: ValidationOptions;
  existingDays(year: number): readonly DayRecord[];
  unreadable(year: number): boolean;
}

const SUMMARY_KEYS = ['added', 'updated', 'unchanged', 'conflicts'] as const;

export function planImport(files: readonly ImportFile[], context: ImportContext): ImportPlan {
  const plan: ImportPlan = { years: [], rejected: [] };
  const userId = context.profile.userId;
  const accepted = files.filter((file) => isDataFileName(file.name));
  for (const file of files) {
    if (!accepted.includes(file)) {
      plan.rejected.push({ name: file.name, reason: 'not a Chronos file name (profile.json or YYYY.jsonl)' });
    }
  }
  const profiles = accepted.filter((file) => file.name.endsWith('.json'));
  const years = accepted.filter((file) => file.name.endsWith('.jsonl'));

  let winner = context.profile;
  for (const file of profiles) {
    try {
      const incoming = parseProfile(file.text, file.name);
      if (incoming.userId !== userId) throw new Error(`belongs to user “${incoming.userId}”`);
      if (compareProfiles(winner, incoming).incomingWins) winner = incoming;
      if (winner === incoming || !plan.profile) {
        plan.profile = { incoming, existing: context.profile, ...compareProfiles(context.profile, incoming) };
      }
    } catch (error) {
      plan.rejected.push({ name: file.name, reason: errorMessage(error) });
    }
  }

  for (const file of years) {
    try {
      const year = Number(file.name.slice(0, 4));
      const parsed = parseYear(file.text, file.name, { userId, year });
      const errors = parsed.days.flatMap((day) =>
        dayIssues(winner, day, context.clock, context.options)
          .filter((issue) => issue.severity === 'error' && issue.code !== 'outside-employment')
          .map((issue) => `${day.date}: ${issue.message}`),
      );
      if (errors.length > 0) {
        throw new Error(errors.slice(0, 5).join('; ') + (errors.length > 5 ? ` (and ${errors.length - 5} more)` : ''));
      }
      if (context.unreadable(year)) throw new Error(`the existing ${year}.jsonl couldn't be read`);
      const existing = context.existingDays(year);
      const previous = plan.years.find((entry) => entry.year === year);
      const merged = mergeDays(previous?.days ?? existing, parsed.days);
      const known = new Set(existing);
      const changed = merged.days.length !== existing.length || merged.days.some((day) => !known.has(day));
      if (previous) {
        previous.names.push(file.name);
        previous.days = merged.days;
        previous.changed = changed;
        for (const key of SUMMARY_KEYS) previous.summary[key].push(...merged.summary[key]);
      } else {
        plan.years.push({ year, names: [file.name], days: merged.days, summary: merged.summary, changed });
      }
    } catch (error) {
      plan.rejected.push({ name: file.name, reason: errorMessage(error) });
    }
  }
  plan.years.sort((a, b) => a.year - b.year);
  return plan;
}

export function changedYears(plan: ImportPlan): YearPlan[] {
  return plan.years.filter((year) => year.changed);
}

/** The profile wins or a year changed. */
export function hasChanges(plan: ImportPlan): boolean {
  return !!plan.profile?.incomingWins || changedYears(plan).length > 0;
}
