import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  compareProfiles,
  contentWithoutTimestamp,
  mergeDays,
  userIdFromName,
} from '../src/domain/merge.ts';
import { day, referenceProfile } from './helpers.ts';

const at = (record: ReturnType<typeof day>, updatedAt: string): ReturnType<typeof day> => ({ ...record, updatedAt });

describe('canonical JSON', () => {
  it('sorts keys, drops undefined, keeps array order', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: undefined, c: 'x' }] })).toBe('{"a":[2,{"c":"x"}],"b":1}');
    expect(contentWithoutTimestamp(day('2026-11-19', 'v'))).toContain('"updatedAt":""');
  });
});

describe('mergeDays (F11)', () => {
  const base = day('2026-11-19', 'w', ['08:00-12:00']);

  it('adds unknown dates and sorts the result', () => {
    const result = mergeDays([day('2026-11-20', 'v')], [base]);
    expect(result.days.map((item) => item.date)).toEqual(['2026-11-19', '2026-11-20']);
    expect(result.summary.added).toEqual(['2026-11-19']);
  });

  it('takes the later record, keeps the existing one with the same content', () => {
    const changed = at(day('2026-11-19', 'v'), '2026-11-21T08:00:00+01:00');
    expect(mergeDays([base], [changed])).toMatchObject({ days: [changed], summary: { updated: ['2026-11-19'] } });
    const sameContent = at(base, '2026-11-21T08:00:00+01:00');
    expect(mergeDays([base], [sameContent])).toMatchObject({ days: [base], summary: { unchanged: ['2026-11-19'] } });
    const older = at(day('2026-11-19', 'v'), '2026-11-01T08:00:00+01:00');
    expect(mergeDays([base], [older])).toMatchObject({ days: [base], summary: { unchanged: ['2026-11-19'] } });
  });

  it('compares instants, and lets the larger canonical JSON win a tie', () => {
    const sameInstant = at(base, '2026-11-20T07:00:00Z');
    expect(mergeDays([base], [sameInstant]).summary.conflicts).toEqual(['2026-11-19']);
    expect(mergeDays([base], [base]).summary.unchanged).toEqual(['2026-11-19']);
    const other = day('2026-11-19', 'v');
    const result = mergeDays([base], [other]);
    expect(result.summary.conflicts).toEqual(['2026-11-19']);
    expect(result.days[0]).toBe(canonicalJson(other) > canonicalJson(base) ? other : base);
    expect(mergeDays([other], [base]).days[0]).toBe(result.days[0]);
  });

  it('is idempotent', () => {
    const first = mergeDays([], [base, day('2026-11-20', 'v')]);
    const second = mergeDays(first.days, [base, day('2026-11-20', 'v')]);
    expect(second.summary).toEqual({ added: [], updated: [], unchanged: ['2026-11-19', '2026-11-20'], conflicts: [] });
  });
});

describe('compareProfiles', () => {
  const profile = referenceProfile();

  it('without an existing profile the incoming one wins', () => {
    expect(compareProfiles(null, profile)).toMatchObject({ incomingWins: true, conflict: false });
  });

  it('a newer profile with the same content changes nothing', () => {
    expect(compareProfiles(profile, { ...profile, updatedAt: '2026-12-01T00:00:00+01:00' })).toEqual({
      incomingWins: false,
      conflict: false,
      differences: [],
    });
  });

  it('the later profile wins and lists the differences', () => {
    const newer = { ...profile, displayName: 'Peter B. Parker', updatedAt: '2026-12-01T00:00:00+01:00' };
    expect(compareProfiles(profile, newer)).toEqual({
      incomingWins: true,
      conflict: false,
      differences: ['displayName'],
    });
    expect(compareProfiles(newer, profile)).toMatchObject({ incomingWins: false, differences: ['displayName'] });
    const { additionalVacation: _, ...without } = profile;
    expect(compareProfiles(profile, { ...without, updatedAt: '2026-12-01T00:00:00+01:00' }).differences).toEqual([
      'additionalVacation',
    ]);
  });

  it('a tie is decided by the canonical JSON', () => {
    const tie = { ...profile, displayName: 'Zed' };
    expect(compareProfiles(profile, tie)).toEqual({ incomingWins: true, conflict: true, differences: ['displayName'] });
    expect(compareProfiles(tie, profile)).toEqual({
      incomingWins: false,
      conflict: true,
      differences: ['displayName'],
    });
  });
});

describe('userIdFromName (F1)', () => {
  it.each([
    ['Anna Müller', 'anna-mueller'],
    ['Peter  Parker', 'peter-parker'],
    ['Anna Maria Müller', 'anna-mueller'],
    ['Madonna', 'madonna'],
    ['José Ñúñez', 'jose-nunez'],
    ['Weiß', 'weiss'],
    ['Ötzi Über', 'oetzi-ueber'],
    ['  ', 'user'],
    ['李', 'user'],
    ['A', 'user'],
    ['Jean-Luc Picard', 'jean-luc-picard'],
  ])('%s → %s', (name, id) => {
    expect(userIdFromName(name)).toBe(id);
  });

  it('shortens long names to initial and last name, then cuts to 48', () => {
    const first = 'a'.repeat(45);
    expect(userIdFromName(`${first} Mueller`)).toBe('a-mueller');
    expect(userIdFromName(`Anna ${'b'.repeat(60)}`)).toBe(`a-${'b'.repeat(46)}`);
    expect(userIdFromName('x'.repeat(60))).toBe('x'.repeat(48));
  });

  it('appends -2, -3 … if the ID exists', () => {
    expect(userIdFromName('Anna Müller', ['anna-mueller'])).toBe('anna-mueller-2');
    expect(userIdFromName('Anna Müller', ['anna-mueller', 'anna-mueller-2'])).toBe('anna-mueller-3');
    const long = 'x'.repeat(48);
    expect(userIdFromName('x'.repeat(60), [long])).toBe(`${'x'.repeat(46)}-2`);
  });
});
