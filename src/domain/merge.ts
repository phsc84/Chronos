/** Merge rules (F11) and the user ID (F1, §16.8). */
import { USER_ID_MAX, type DayRecord, type Profile } from './model.ts';
import { byDate } from './days.ts';
import { compareInstants } from './time.ts';

/** Object keys sorted by UTF-16 code units, `undefined` left out, no spaces. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Canonical JSON with `updatedAt` set to `''`. */
export function contentWithoutTimestamp(day: DayRecord): string {
  return canonicalJson({ ...day, updatedAt: '' });
}

export interface MergeSummary {
  added: string[];
  updated: string[];
  unchanged: string[];
  conflicts: string[];
}

export function emptySummary(): MergeSummary {
  return { added: [], updated: [], unchanged: [], conflicts: [] };
}

export function mergeDays(
  existing: readonly DayRecord[],
  incoming: readonly DayRecord[],
): { days: DayRecord[]; summary: MergeSummary } {
  const byKey = new Map(existing.map((day) => [day.date, day]));
  const summary = emptySummary();
  for (const day of incoming) {
    const current = byKey.get(day.date);
    if (!current) {
      byKey.set(day.date, day);
      summary.added.push(day.date);
      continue;
    }
    const order = compareInstants(day.updatedAt, current.updatedAt);
    if (order > 0) {
      if (contentWithoutTimestamp(day) === contentWithoutTimestamp(current)) {
        summary.unchanged.push(day.date);
      } else {
        byKey.set(day.date, day);
        summary.updated.push(day.date);
      }
    } else if (order < 0) {
      summary.unchanged.push(day.date);
    } else {
      const ours = canonicalJson(current);
      const theirs = canonicalJson(day);
      if (ours === theirs) {
        summary.unchanged.push(day.date);
      } else {
        if (theirs > ours) byKey.set(day.date, day);
        summary.conflicts.push(day.date);
      }
    }
  }
  return { days: [...byKey.values()].sort(byDate), summary };
}

export interface ProfileComparison {
  incomingWins: boolean;
  conflict: boolean;
  /** Top-level keys (except `updatedAt`) whose content differs. */
  differences: string[];
}

export function compareProfiles(existing: Profile | null | undefined, incoming: Profile): ProfileComparison {
  if (!existing) return { incomingWins: true, conflict: false, differences: Object.keys(incoming) };
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  keys.delete('updatedAt');
  const ours = existing as unknown as Record<string, unknown>;
  const theirs = incoming as unknown as Record<string, unknown>;
  const differences = [...keys].filter((key) => canonicalJson(ours[key]) !== canonicalJson(theirs[key]));
  const order = compareInstants(incoming.updatedAt, existing.updatedAt);
  const conflict = differences.length > 0 && order === 0;
  return {
    incomingWins:
      differences.length > 0 && (order > 0 || (conflict && canonicalJson(incoming) > canonicalJson(existing))),
    conflict,
    differences,
  };
}

function idWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** `firstname-lastname` from a name, unique among `taken` (F1). */
export function userIdFromName(name: string, taken: readonly string[] = []): string {
  const words = name.trim().split(/\s+/).map(idWord).filter(Boolean);
  const first = words[0] ?? '';
  const last = words.at(-1) ?? '';
  const fit = (id: string): string => id.slice(0, USER_ID_MAX).replace(/-+$/, '');
  let base = words.length > 1 ? `${first}-${last}` : first;
  if (base.length > USER_ID_MAX && words.length > 1) base = `${first[0] ?? ''}-${last}`;
  base = fit(base);
  if (base.length < 2) base = 'user';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) {
    id = `${fit(base.slice(0, USER_ID_MAX - String(n).length - 1))}-${n}`;
  }
  return id;
}
