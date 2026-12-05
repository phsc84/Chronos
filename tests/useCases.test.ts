import { describe, expect, it } from 'vitest';
import { ChronosApp } from '../src/app/useCases.ts';
import { hasChanges } from '../src/app/importPlan.ts';
import { FallbackStore } from '../src/storage/fallbackStore.ts';
import { FsAccessStore } from '../src/storage/fsAccessStore.ts';
import { serializeProfile, serializeYear } from '../src/storage/serialization.ts';
import { emptyYear } from '../src/domain/days.ts';
import { day, fakeNow, interval, MemoryDirectory, referenceProfile, SETTINGS } from './helpers.ts';

async function create(start?: string) {
  const clock = fakeNow(start);
  const store = new FallbackStore(() => undefined);
  const app = await ChronosApp.create(store, referenceProfile(), { ...SETTINGS }, clock.now);
  return { app, store, clock };
}

const text = async (store: FallbackStore, name: string): Promise<string> => store.readText('peter-parker', name);

describe('days', () => {
  it('saves a day, sets w for times and writes the year file', async () => {
    const { app, store } = await create();
    const issues = app.saveDay('2026-11-19', { intervals: [interval('2026-11-19', '07:15-12:00')] });
    expect(issues).toEqual([]);
    expect(app.day('2026-11-19')).toMatchObject({ code: 'w', note: '', updatedAt: '2026-11-20T09:30:00+01:00' });
    expect(app.saving).toBe(true);
    await app.flush();
    expect(await text(store, '2026.jsonl')).toContain('"date":"2026-11-19"');
    expect(app.evaluate('2026-11-19').worked).toBe(285);
  });

  it('refuses errors, ignores unchanged and new empty days', async () => {
    const { app, store } = await create();
    expect(app.saveDay('2026-11-19', { note: 'a\nb' })[0]?.code).toBe('note-lines');
    expect(app.saveDay('2026-11-19', { code: null })).toEqual([]);
    expect(app.day('2026-11-19')).toBeUndefined();
    app.saveDay('2026-11-19', { code: 'v', note: 'x' });
    const before = app.day('2026-11-19');
    app.saveDay('2026-11-19', { code: 'v' });
    expect(app.day('2026-11-19')).toBe(before);
    await app.flush();
    expect(await store.listFiles('peter-parker')).toEqual(['2026.jsonl', 'profile.json']);
  });

  it('clears a day but keeps an empty record (R6)', async () => {
    const { app } = await create();
    expect(app.clearDay('2026-11-19')).toEqual([]);
    app.saveDay('2026-11-19', { code: 'v', note: 'x' });
    app.clearDay('2026-11-19');
    expect(app.day('2026-11-19')).toMatchObject({ code: null, intervals: [], note: '' });
    expect(app.clearDay('2026-11-19')).toEqual([]);
  });

  it('adds the employment period of a new year (D8) without recording it for undo', async () => {
    const { app } = await create();
    app.saveDay('2027-01-04', { code: 'v' });
    expect(app.profile.years.map((entry) => entry.year)).toEqual([2026, 2027]);
    app.undo();
    expect(app.profile.years.map((entry) => entry.year)).toEqual([2026, 2027]);
    expect(app.day('2027-01-04')?.code).toBeNull();
  });
});

describe('check-in / check-out (F4)', () => {
  it('checks in rounded down and out rounded up', async () => {
    const { app, clock } = await create('2026-11-20T07:12:41+01:00');
    expect(app.checkOut()[0]?.message).toBe('You are not checked in today.');
    expect(app.checkIn()).toMatchObject({ ok: true });
    expect(app.day('2026-11-20')?.intervals).toEqual([{ in: '2026-11-20T07:12:00+01:00', out: null }]);
    expect(app.checkIn()).toEqual({ ok: false, reason: 'already-checked-in' });
    clock.advance(10_000);
    app.checkOut();
    expect(app.day('2026-11-20')?.intervals[0]?.out).toBe('2026-11-20T07:13:00+01:00');
    clock.advance(5_000);
    app.checkIn();
    expect(app.day('2026-11-20')?.intervals).toEqual([{ in: '2026-11-20T07:12:00+01:00', out: null }]);
  });

  it('blocks check-in while a past day has an open interval', async () => {
    const { app } = await create();
    app.saveDay('2026-11-19', { intervals: [interval('2026-11-19', '08:00-')] });
    expect(app.checkIn()).toEqual({ ok: false, reason: 'missing-checkout', date: '2026-11-19' });
    app.setCheckOut('2026-11-19', 17 * 60 + 9);
    expect(app.day('2026-11-19')?.intervals[0]?.out).toBe('2026-11-19T17:09:00+01:00');
    expect(app.openIntervals()).toEqual([]);
  });

  it('names the interval a check-in overlaps', async () => {
    const { app } = await create();
    app.saveDay('2026-11-20', { intervals: [interval('2026-11-20', '07:00-12:00')] });
    const result = app.checkIn();
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    if (!result.ok && result.reason === 'invalid') {
      expect(result.issues.find((issue) => issue.code === 'overlap')?.message).toBe(
        "Can't check in at 09:30: it overlaps 07:00–12:00.",
      );
    }
  });

  it('continues after midnight as one undo step', async () => {
    const { app, clock } = await create('2026-11-19T22:00:00+01:00');
    app.checkIn();
    expect(app.continueAfterMidnight('2026-11-19')).toBe(false);
    clock.set('2026-11-20T00:00:04+01:00');
    expect(app.continueAfterMidnight('2026-11-19')).toBe(true);
    expect(app.day('2026-11-19')?.intervals[0]?.out).toBe('2026-11-20T00:00:00+01:00');
    expect(app.day('2026-11-20')).toMatchObject({
      code: 'w',
      intervals: [{ in: '2026-11-20T00:00:00+01:00', out: null }],
    });
    expect(app.undo()).toEqual({ kind: 'days', dates: ['2026-11-19', '2026-11-20'] });
  });
});

describe('date range (F5)', () => {
  it('books working days and skips conflicts unless chosen (acceptance 5)', async () => {
    const { app } = await create();
    app.saveDay('2026-12-25', { code: 'p' });
    app.saveDay('2026-12-22', { code: 'v', note: 'kept' });
    const plan = app.planRange('2026-12-21', '2026-12-31', 'v');
    expect(plan.dates).toHaveLength(9);
    expect(plan.conflicts).toEqual([{ date: '2026-12-25', code: 'p', hasTimes: false }]);
    expect(app.applyRange('2026-12-21', '2026-12-31', 'v')).toHaveLength(7);
    expect(app.day('2026-12-22')?.note).toBe('kept');
    expect(app.day('2026-12-25')?.code).toBe('p');
    expect(app.applyRange('2026-12-21', '2026-12-31', 'v', new Set(['2026-12-25']))).toEqual(['2026-12-25']);
    expect(app.undo()).toEqual({ kind: 'days', dates: ['2026-12-25'] });
  });
});

describe('undo and redo', () => {
  it('replays days, profile and settings', async () => {
    const { app } = await create();
    expect(app.undo()).toBeNull();
    app.saveDay('2026-11-19', { code: 'v' });
    app.saveDay('2026-11-19', { code: 'c' });
    expect(app.undo()).toEqual({ kind: 'days', dates: ['2026-11-19'] });
    expect(app.day('2026-11-19')?.code).toBe('v');
    expect(app.redo()).toEqual({ kind: 'days', dates: ['2026-11-19'] });
    expect(app.day('2026-11-19')?.code).toBe('c');
    expect(app.saveProfile({ ...app.profile, displayName: 'Peter B. Parker' })).toEqual([]);
    expect(app.saveProfile({ ...app.profile })).toEqual([]);
    expect(app.undo()).toEqual({ kind: 'profile' });
    expect(app.profile.displayName).toBe('Peter Parker');
    app.changeSettings({ ...app.settings, dailyWarningHours: 8 });
    app.changeSettings({ ...app.settings, userId: 'peter-parker' });
    expect(app.undo()).toEqual({ kind: 'settings' });
    expect(app.settings).toMatchObject({ dailyWarningHours: 12, userId: 'peter-parker' });
    expect(app.redo()).toEqual({ kind: 'settings' });
    expect(app.redo()).toBeNull();
  });

  it('keeps 100 changes', async () => {
    const { app } = await create();
    for (let index = 0; index < 101; index += 1) app.saveDay('2026-11-19', { note: String(index) });
    let count = 0;
    while (app.undo()) count += 1;
    expect(count).toBe(100);
    expect(app.day('2026-11-19')?.note).toBe('0');
  });
});

describe('profile', () => {
  it('refuses invalid profiles and a changed user ID', async () => {
    const { app } = await create();
    expect(app.saveProfile({ ...app.profile, schedule: [] })).toEqual(['schedule needs at least one entry']);
    expect(app.saveProfile({ ...app.profile, userId: 'anna' })).toEqual(['The user ID cannot be changed.']);
    await expect(
      ChronosApp.create(new FallbackStore(() => undefined), { ...referenceProfile(), years: 1 } as never, SETTINGS),
    ).rejects.toThrow('years must be a list');
  });

  it('lists days outside the employment period', async () => {
    const { app } = await create();
    app.saveDay('2026-03-02', { code: 'v' });
    app.saveProfile({
      ...app.profile,
      years: [{ year: 2026, employmentStart: '2026-07-01', employmentEnd: '2026-12-31' }],
    });
    expect(app.daysOutsideEmployment()).toEqual(['2026-03-02']);
  });
});

describe('opening a folder', () => {
  it('reads the years and remembers unreadable ones', async () => {
    const root = new MemoryDirectory('chronos-data');
    const user = root.dir('peter-parker');
    user.file('profile.json', serializeProfile(referenceProfile()));
    user.file('2026.jsonl', serializeYear({ ...emptyYear('peter-parker', 2026), days: [day('2026-11-19', 'v')] }));
    user.file('2025.jsonl', '{broken');
    user.file(
      '2026-LAPTOP.jsonl',
      serializeYear({ ...emptyYear('peter-parker', 2026), days: [day('2026-11-23', 'v')] }),
    );
    const store = new FsAccessStore(root.handle);
    const app = await ChronosApp.open(store, 'peter-parker', SETTINGS, fakeNow().now);
    expect(app.knownYears()).toEqual([2026]);
    expect([...app.failedFiles.keys()]).toEqual([2025]);
    expect(app.saveDay('2025-03-03', { code: 'v' })[0]?.message).toBe(
      "2025.jsonl couldn't be read, so changes in 2025 can't be saved.",
    );
    expect(app.hasYearData(2026)).toBe(true);
    expect(app.navigationRange()).toEqual({ first: '2026-11', last: '2027-12' });
    expect(await app.conflictCopies()).toEqual(['2026-LAPTOP.jsonl']);
    const plan = app.prepareImport([await app.readConflictCopy('2026-LAPTOP.jsonl')]);
    expect(hasChanges(plan)).toBe(true);
    app.commitImport(plan);
    await app.flush();
    await app.deleteFile('2026-LAPTOP.jsonl');
    expect(await app.files()).toEqual(['2025.jsonl', '2026.jsonl', 'profile.json']);
    expect(app.day('2026-11-23')?.code).toBe('v');
    await expect(ChronosApp.open(store, 'nobody', SETTINGS)).rejects.toThrow('No profile found for “nobody”.');
  });
});

describe('changes made elsewhere (§5.1)', () => {
  async function twoWindows() {
    const root = new MemoryDirectory('chronos-data');
    const clock = fakeNow();
    const first = await ChronosApp.create(new FsAccessStore(root.handle), referenceProfile(), SETTINGS, clock.now);
    first.saveDay('2026-11-19', { code: 'v' });
    await first.flush();
    const second = await ChronosApp.open(new FsAccessStore(root.handle), 'peter-parker', SETTINGS, clock.now);
    return { root, clock, first, second };
  }

  it('merges a year file changed in another window instead of overwriting it', async () => {
    const { root, clock, first, second } = await twoWindows();
    const notices: string[] = [];
    first.onNotice((message) => notices.push(message));
    clock.advance(60_000);
    second.saveDay('2026-11-23', { code: 'v' });
    await second.flush();
    first.saveDay('2026-11-24', { code: 'v' });
    await first.flush();
    expect(notices).toEqual(['Changes made in another window or on another machine were taken over (2026.jsonl).']);
    const text = root.text('peter-parker/2026.jsonl') ?? '';
    expect(text).toContain('2026-11-23');
    expect(text).toContain('2026-11-24');
    expect(first.undo()).toBeNull();
  });

  it('takes over changed files on sync, and the later profile wins', async () => {
    const { first, second, clock } = await twoWindows();
    clock.advance(60_000);
    second.saveDay('2026-11-23', { code: 'c' });
    second.saveProfile({ ...second.profile, displayName: 'Other window' });
    await second.flush();
    const [taken] = await Promise.all([first.sync(), first.sync()]);
    expect(taken).toEqual(['2026.jsonl', 'profile.json']);
    expect(first.profile.displayName).toBe('Other window');
    expect(first.day('2026-11-23')?.code).toBe('c');
    expect(await first.sync()).toEqual([]);
  });

  it('writes its own profile when it is newer', async () => {
    const { first, second, clock, root } = await twoWindows();
    second.saveProfile({ ...second.profile, displayName: 'Second' });
    await second.flush();
    clock.advance(60_000);
    first.saveProfile({ ...first.profile, displayName: 'First' });
    await first.flush();
    expect(root.text('peter-parker/profile.json')).toContain('"displayName": "First"');
  });

  it('reports a failed write to the error listeners and on flush', async () => {
    const { app, store } = await create();
    const errors: unknown[] = [];
    app.onError((error) => errors.push(error));
    store.load([{ name: 'profile.json', text: '{"userId":"peter-parker"}' }]);
    await store.readProfile('peter-parker').catch(() => undefined);
    app.saveProfile({ ...app.profile, displayName: 'X' });
    await expect(app.flush()).rejects.toThrow("profile.json couldn't be read completely");
    expect(errors).toHaveLength(1);
    await app.flush();
  });
});

describe('import (F11)', () => {
  const yearText = (days: ReturnType<typeof day>[], userId = 'peter-parker'): string =>
    serializeYear({ ...emptyYear(userId, 2026), days });

  it('rejects other names, other users and invalid days', async () => {
    const { app } = await create();
    const invalid = Array.from({ length: 7 }, (_, index) => day(`2026-11-0${index + 2}`, null, [], { note: 'a\nb' }));
    const plan = app.prepareImport([
      { name: 'notes.txt', text: '' },
      { name: 'profile.json', text: serializeProfile({ ...referenceProfile(), userId: 'anna' }) },
      { name: 'profile-PC.json', text: '{' },
      { name: '2026.jsonl', text: yearText([], 'anna') },
      { name: '2026-PC.jsonl', text: yearText(invalid) },
    ]);
    expect(plan.rejected.map((file) => `${file.name}: ${file.reason}`)).toEqual([
      'notes.txt: not a Chronos file name (profile.json or YYYY.jsonl)',
      'profile.json: belongs to user “anna”',
      expect.stringMatching(/^profile-PC\.json: profile-PC\.json: invalid JSON/) as string,
      '2026.jsonl: 2026.jsonl: line 1: belongs to user “anna”, expected “peter-parker”',
      `2026-PC.jsonl: ${['02', '03', '04', '05', '06'].map((d) => `2026-11-${d}: The note must be a single line.`).join('; ')} (and 2 more)`,
    ]);
    expect(hasChanges(plan)).toBe(false);
  });

  it('merges several files of one year, the newer profile wins, and a second import changes nothing (acceptance 8)', async () => {
    const { app, clock } = await create();
    app.saveDay('2026-11-19', { code: 'v' });
    clock.advance(60_000);
    const newer = { ...referenceProfile(), displayName: 'Peter B. Parker', updatedAt: '2026-11-21T08:00:00+01:00' };
    const files = [
      { name: 'profile.json', text: serializeProfile(newer) },
      { name: 'profile-OLD.json', text: serializeProfile(referenceProfile()) },
      { name: '2026.jsonl', text: yearText([day('2026-11-23', 'v')]) },
      { name: '2026-PC.jsonl', text: yearText([day('2026-11-24', 'vw', ['08:00-12:12']), day('2026-11-19', 'c')]) },
    ];
    const plan = app.prepareImport(files);
    expect(plan.profile).toMatchObject({ incomingWins: true, differences: ['displayName'] });
    expect(plan.years).toHaveLength(1);
    expect(plan.years[0]).toMatchObject({ names: ['2026.jsonl', '2026-PC.jsonl'], changed: true });
    expect(plan.years[0]?.summary).toMatchObject({ added: ['2026-11-23', '2026-11-24'], unchanged: ['2026-11-19'] });
    app.commitImport(plan);
    expect(app.profile.displayName).toBe('Peter B. Parker');
    expect(app.undo()).toBeNull();
    const again = app.prepareImport(files);
    expect(hasChanges(again)).toBe(false);
    expect(again.years[0]?.summary.added).toEqual([]);
  });

  it("refuses a year whose file couldn't be read", async () => {
    const root = new MemoryDirectory('chronos-data');
    const user = root.dir('peter-parker');
    user.file('profile.json', serializeProfile(referenceProfile()));
    user.file('2026.jsonl', 'broken');
    const app = await ChronosApp.open(new FsAccessStore(root.handle), 'peter-parker', SETTINGS, fakeNow().now);
    const plan = app.prepareImport([{ name: '2026.jsonl', text: yearText([day('2026-11-23', 'v')]) }]);
    expect(plan.rejected[0]?.reason).toBe("the existing 2026.jsonl couldn't be read");
  });
});

describe('subscriptions', () => {
  it('notifies listeners and stops after unsubscribe', async () => {
    const { app } = await create();
    let calls = 0;
    const stop = app.subscribe(() => (calls += 1));
    app.saveDay('2026-11-19', { code: 'v' });
    stop();
    app.saveDay('2026-11-19', { code: 'c' });
    expect(calls).toBe(1);
    expect(app.location).toBe('loaded files');
    expect(app.fallback).toBe(true);
    expect(app.issues('2026-11-18')).toEqual([]);
    expect(app.results(2026)).toBe(app.results(2026));
  });

  it('evaluates today anew while checked in', async () => {
    const { app, clock } = await create('2026-11-20T08:00:00+01:00');
    app.checkIn();
    clock.advance(30 * 60_000);
    expect(app.evaluate('2026-11-20').worked).toBe(30);
  });
});
