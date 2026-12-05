/** ChronosApp: all state changes (§4.1, §16.7). */
import {
  UNDO_LIMIT,
  type Clock,
  type DayRecord,
  type DayResult,
  type Interval,
  type Issue,
  type Profile,
  type ReportingTypeCode,
  type YearFile,
} from '../domain/model.ts';
import { evaluateDay, isEmployed, isWorkingDay, yearResults } from '../domain/calculations.ts';
import { byDate, dayRecord, emptyYear, fullYear, intervalMinutes, isEmptyDay, sortIntervals } from '../domain/days.ts';
import { canonicalJson, compareProfiles, contentWithoutTimestamp, mergeDays } from '../domain/merge.ts';
import {
  addDays,
  ceilToMinute,
  clockAt,
  dateRange,
  daysBetween,
  formatHhMm,
  instantAt,
  toLocalIso,
  truncateToMinute,
  yearOf,
} from '../domain/time.ts';
import { dayIssues, hasErrors, validateProfile } from '../domain/validation.ts';
import { FileChangedError, type DataStore } from '../storage/DataStore.ts';
import {
  CONFLICT_COPY_PATTERN,
  DataFileError,
  PROFILE_FILE,
  YEAR_FILE_PATTERN,
  yearFileName,
} from '../storage/serialization.ts';
import type { Settings } from '../storage/settings.ts';
import { changedYears, planImport, type ImportFile, type ImportPlan } from './importPlan.ts';

type Change =
  | { kind: 'days'; before: DayRecord[]; after: DayRecord[] }
  | { kind: 'profile'; before: Profile; after: Profile }
  | { kind: 'settings'; before: Settings; after: Settings };

export type ReplayResult = { kind: 'days'; dates: string[] } | { kind: 'profile' } | { kind: 'settings' };

export type CheckInResult =
  | { ok: true; issues: Issue[] }
  | { ok: false; reason: 'missing-checkout'; date: string }
  | { ok: false; reason: 'already-checked-in' }
  | { ok: false; reason: 'invalid'; issues: Issue[] };

export interface DayPatch {
  code?: ReportingTypeCode | null;
  intervals?: Interval[];
  note?: string;
}

export interface RangePlan {
  /** Working days within the employment period. */
  dates: string[];
  conflicts: { date: string; code: ReportingTypeCode | null; hasTimes: boolean }[];
}

/** The months that can be navigated to, as `YYYY-MM`. */
export interface NavigationRange {
  first: string;
  last: string;
}

type MergeOutcome = 'disk' | 'memory' | 'same';

export class ChronosApp {
  private readonly store: DataStore;
  profile: Profile;
  settings: Settings;
  /** Years whose file couldn't be read; changes in them can't be saved. */
  readonly failedFiles = new Map<number, unknown>();
  private readonly years = new Map<number, YearFile>();
  private readonly index = new Map<string, DayRecord>();
  private readonly listeners = new Set<() => void>();
  private readonly errorListeners = new Set<(error: unknown) => void>();
  private readonly noticeListeners = new Set<(text: string) => void>();
  private writes: Promise<void> = Promise.resolve();
  private inflight = 0;
  private writeError: { error: unknown } | undefined;
  private syncing: Promise<string[]> | undefined;
  private readonly pending = new Map<string, () => Promise<void>>();
  private readonly now: () => Date;
  private readonly undoStack: Change[] = [];
  private readonly redoStack: Change[] = [];
  private version = 0;
  private cached: { key: string; results: (year: number) => DayResult[] } | undefined;

  private constructor(store: DataStore, profile: Profile, settings: Settings, now: () => Date) {
    this.store = store;
    this.profile = profile;
    this.settings = settings;
    this.now = now;
  }

  static async open(store: DataStore, userId: string, settings: Settings, now = () => new Date()): Promise<ChronosApp> {
    const profile = await store.readProfile(userId);
    if (!profile) throw new Error(`No profile found for “${userId}”.`);
    const app = new ChronosApp(store, profile, settings, now);
    for (const year of await store.listYears(userId)) {
      try {
        app.setYear(await store.readYear(userId, year));
      } catch (error) {
        app.failedFiles.set(year, error);
      }
    }
    return app;
  }

  static async create(
    store: DataStore,
    profile: Profile,
    settings: Settings,
    now = () => new Date(),
  ): Promise<ChronosApp> {
    const problems = validateProfile(profile);
    if (problems.length > 0) throw new Error(problems.join('; '));
    await store.writeProfile(profile);
    return new ChronosApp(store, profile, settings, now);
  }

  get userId(): string {
    return this.profile.userId;
  }

  get location(): string {
    return this.store.location;
  }

  get fallback(): boolean {
    return this.store.mode === 'fallback';
  }

  /** The files of the user folder, after the queued writes. */
  async files(): Promise<string[]> {
    await this.writes;
    return this.store.listFiles(this.userId);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onError(listener: (error: unknown) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  onNotice(listener: (text: string) => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  /** Queues a write; a change for a key whose write hasn't started yet replaces the queued content. */
  private enqueue(key: string, write: () => Promise<void>): void {
    const queued = this.pending.has(key);
    this.pending.set(key, write);
    if (queued) return;
    this.inflight += 1;
    const run = (): Promise<void> | undefined => {
      const next = this.pending.get(key);
      this.pending.delete(key);
      return next?.();
    };
    this.writes = this.writes
      .then(run)
      .catch((error: unknown) => {
        this.writeError ??= { error };
        for (const listener of this.errorListeners) listener(error);
        if (this.errorListeners.size === 0) console.error(error);
      })
      .finally(() => {
        this.inflight -= 1;
      });
  }

  /** True while writes are queued or running. */
  get saving(): boolean {
    return this.inflight > 0;
  }

  /** Waits for the queued writes and throws the first error since the last flush. */
  async flush(): Promise<void> {
    await this.writes;
    const failed = this.writeError;
    this.writeError = undefined;
    if (failed) throw failed.error;
  }

  clock(): Clock {
    return clockAt(this.now());
  }

  private timestamp(): string {
    return toLocalIso(this.now());
  }

  readonly lookup = (date: string): DayRecord | undefined => this.index.get(date);

  day(date: string): DayRecord | undefined {
    return this.index.get(date);
  }

  /** The result of one day, from the year cache. */
  evaluate(date: string): DayResult {
    const year = yearOf(date);
    return (
      this.results(year)[daysBetween(`${year}-01-01`, date)] ??
      evaluateDay(this.profile, this.index.get(date), date, this.clock())
    );
  }

  /** Results of a year, cached per change counter and day; today is evaluated anew while it has an open interval. */
  readonly results = (year: number): DayResult[] => {
    const clock = this.clock();
    const key = `${this.version} ${clock.today}`;
    if (this.cached?.key !== key) this.cached = { key, results: yearResults(this.profile, this.lookup, clock) };
    const results = this.cached.results(year);
    const today = this.index.get(clock.today);
    if (yearOf(clock.today) !== year || !today?.intervals.some((interval) => interval.out === null)) return results;
    return results.map((result) =>
      result.date === clock.today ? evaluateDay(this.profile, today, clock.today, clock) : result,
    );
  };

  issues(date: string, clock: Clock = this.clock(), worked?: number): Issue[] {
    const day = this.index.get(date);
    return day ? dayIssues(this.profile, day, clock, this.settings, worked) : [];
  }

  /** Years with a file or an employment period. */
  knownYears(): number[] {
    return [...new Set([...this.years.keys(), ...this.profile.years.map((entry) => entry.year)])].sort((a, b) => a - b);
  }

  /**
   * From the earlier of the current month and the first month with a non-empty day,
   * to the later of December of next year and the last month with a non-empty day.
   */
  navigationRange(clock: Clock = this.clock()): NavigationRange {
    let first = clock.today.slice(0, 7);
    let last = `${yearOf(clock.today) + 1}-12`;
    for (const day of this.index.values()) {
      if (isEmptyDay(day)) continue;
      const month = day.date.slice(0, 7);
      if (month < first) first = month;
      if (month > last) last = month;
    }
    return { first, last };
  }

  private setYear(file: YearFile): void {
    const previous = this.years.get(file.header.year);
    for (const day of previous?.days ?? []) this.index.delete(day.date);
    this.years.set(file.header.year, file);
    for (const day of file.days) this.index.set(day.date, day);
  }

  private yearError(year: number): Issue | null {
    return this.failedFiles.has(year)
      ? {
          severity: 'error',
          code: 'file-unreadable',
          message: `${year}.jsonl couldn't be read, so changes in ${year} can't be saved.`,
        }
      : null;
  }

  /** Adds a full-year employment period for years the profile doesn't have yet (D8). */
  private ensureYears(years: Iterable<number>): boolean {
    const missing = [...new Set(years)].filter((year) => !this.profile.years.some((entry) => entry.year === year));
    if (missing.length === 0) return false;
    this.profile = {
      ...this.profile,
      years: [...this.profile.years, ...missing.map(fullYear)].sort((a, b) => a.year - b.year),
      updatedAt: this.timestamp(),
    };
    return true;
  }

  private record(change: Change): void {
    this.undoStack.push(change);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  private commit(days: DayRecord[], recordUndo = true): void {
    if (recordUndo) {
      const before = days.map((day) => this.index.get(day.date) ?? dayRecord(day.date, null, [], '', day.updatedAt));
      this.record({ kind: 'days', before, after: [...days] });
    }
    const touched = new Set(days.map((day) => yearOf(day.date)));
    for (const day of days) this.index.set(day.date, day);
    for (const year of touched) {
      const file = this.years.get(year) ?? emptyYear(this.userId, year);
      const byKey = new Map(file.days.map((day) => [day.date, day]));
      for (const day of days) if (yearOf(day.date) === year) byKey.set(day.date, day);
      this.years.set(year, { header: file.header, days: [...byKey.values()].sort(byDate) });
    }
    if (this.ensureYears(touched)) this.writeProfile();
    for (const year of touched) this.writeYear(year);
    this.emit();
  }

  undo(): ReplayResult | null {
    return this.replay(this.undoStack, this.redoStack, 'before');
  }

  redo(): ReplayResult | null {
    return this.replay(this.redoStack, this.undoStack, 'after');
  }

  private replay(from: Change[], to: Change[], side: 'before' | 'after'): ReplayResult | null {
    const change = from.pop();
    if (!change) return null;
    to.push(change);
    if (change.kind === 'settings') {
      const { csvSeparator, csvDecimalSeparator, dailyWarningHours } = change[side];
      this.updateSettings({ ...this.settings, csvSeparator, csvDecimalSeparator, dailyWarningHours });
      return { kind: 'settings' };
    }
    const updatedAt = this.timestamp();
    if (change.kind === 'profile') {
      this.profile = { ...change[side], updatedAt };
      this.writeProfile();
      this.emit();
      return { kind: 'profile' };
    }
    const days = change[side].map((day) => ({ ...day, updatedAt }));
    this.commit(days, false);
    return { kind: 'days', dates: days.map((day) => day.date) };
  }

  private clearHistory(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  /** Saves a change of a day; the returned issues contain errors if it was refused. */
  saveDay(date: string, patch: DayPatch): Issue[] {
    const unreadable = this.yearError(yearOf(date));
    if (unreadable) return [unreadable];
    const existing = this.index.get(date);
    const base = existing ?? dayRecord(date, null, [], '', '');
    const intervals = patch.intervals ? sortIntervals(patch.intervals) : base.intervals;
    let code = patch.code === undefined ? base.code : patch.code;
    if (code === null && patch.code === undefined && patch.intervals && intervals.length > 0) code = 'w';
    const candidate: DayRecord = {
      ...base,
      code,
      intervals,
      note: patch.note ?? base.note ?? '',
      updatedAt: this.timestamp(),
    };
    const issues = dayIssues(this.profile, candidate, this.clock(), this.settings);
    const unchanged = existing
      ? contentWithoutTimestamp(existing) === contentWithoutTimestamp(candidate)
      : isEmptyDay(candidate);
    if (!hasErrors(issues) && !unchanged) this.commit([candidate]);
    return issues;
  }

  /** Clears a day (R6): an empty record with a new time stamp. */
  clearDay(date: string): Issue[] {
    const day = this.index.get(date);
    if (!day || isEmptyDay(day)) return [];
    const unreadable = this.yearError(yearOf(date));
    if (unreadable) return [unreadable];
    this.commit([{ ...day, code: null, intervals: [], note: '', updatedAt: this.timestamp() }]);
    return [];
  }

  /** All open intervals, sorted by date. */
  openIntervals(): { date: string; index: number }[] {
    const open: { date: string; index: number }[] = [];
    for (const day of this.index.values()) {
      day.intervals.forEach((interval, index) => {
        if (interval.out === null) open.push({ date: day.date, index });
      });
    }
    return open.sort(byDate);
  }

  checkIn(): CheckInResult {
    const { today } = this.clock();
    const open = this.openIntervals();
    const past = open.find((entry) => entry.date < today);
    if (past) return { ok: false, reason: 'missing-checkout', date: past.date };
    if (open.some((entry) => entry.date === today)) return { ok: false, reason: 'already-checked-in' };
    const day = this.index.get(today);
    const intervals = [...(day?.intervals ?? [])];
    const last = intervals.at(-1);
    const started: Interval = { in: toLocalIso(truncateToMinute(this.now())), out: null };
    if (last?.out && Date.parse(last.out) === ceilToMinute(this.now()).getTime()) {
      intervals[intervals.length - 1] = { ...last, out: null };
    } else {
      intervals.push(started);
    }
    const issues = this.saveDay(today, { intervals, code: day?.code ?? 'w' });
    if (!hasErrors(issues)) return { ok: true, issues };
    const at = Date.parse(started.in);
    const hit = day?.intervals.find(
      (interval) => interval.out !== null && Date.parse(interval.in) <= at && at < Date.parse(interval.out),
    );
    if (!hit) return { ok: false, reason: 'invalid', issues };
    const { start, end } = intervalMinutes(hit, today);
    const message = `Can't check in at ${formatHhMm(intervalMinutes(started, today).start)}: it overlaps ${formatHhMm(start)}–${formatHhMm(end ?? start)}.`;
    return {
      ok: false,
      reason: 'invalid',
      issues: issues.map((issue) => (issue.code === 'overlap' ? { ...issue, message } : issue)),
    };
  }

  checkOut(): Issue[] {
    const { today } = this.clock();
    if (!this.index.get(today)?.intervals.some((interval) => interval.out === null)) {
      return [{ severity: 'error', code: 'not-checked-in', message: 'You are not checked in today.' }];
    }
    return this.closeOpen(today, toLocalIso(ceilToMinute(this.now())));
  }

  /** The missing check-out of a past day. */
  setCheckOut(date: string, minutes: number): Issue[] {
    return this.closeOpen(date, instantAt(date, minutes));
  }

  /** Splits a check-in still running at midnight (F4): the day ends at 24:00, today continues from 0:00. */
  continueAfterMidnight(date: string): boolean {
    const next = addDays(date, 1);
    const day = this.index.get(date);
    if (
      this.clock().today !== next ||
      !day?.intervals.some((interval) => interval.out === null) ||
      this.yearError(yearOf(date)) ||
      this.yearError(yearOf(next))
    ) {
      return false;
    }
    const updatedAt = this.timestamp();
    const midnight = instantAt(next, 0);
    const following = this.index.get(next);
    const days: DayRecord[] = [
      {
        ...day,
        intervals: day.intervals.map((interval) => (interval.out === null ? { ...interval, out: midnight } : interval)),
        updatedAt,
      },
      {
        ...(following ?? dayRecord(next, null, [], '', updatedAt)),
        code: following?.code ?? 'w',
        intervals: sortIntervals([...(following?.intervals ?? []), { in: midnight, out: null }]),
        updatedAt,
      },
    ];
    const clock = this.clock();
    if (days.some((candidate) => hasErrors(dayIssues(this.profile, candidate, clock, this.settings)))) return false;
    this.commit(days);
    return true;
  }

  private closeOpen(date: string, out: string): Issue[] {
    const day = this.index.get(date);
    if (!day) return [];
    return this.saveDay(date, {
      intervals: day.intervals.map((interval) => (interval.out === null ? { ...interval, out } : interval)),
    });
  }

  /** The days a date range would change, and those that already have times or another code (F5). */
  planRange(from: string, to: string, code: ReportingTypeCode): RangePlan {
    const dates = dateRange(from, to).filter(
      (date) => isWorkingDay(this.profile, date) && isEmployed(this.profile, date),
    );
    const conflicts: RangePlan['conflicts'] = [];
    for (const date of dates) {
      const day = this.index.get(date);
      if (!day) continue;
      const hasTimes = day.intervals.length > 0;
      if (hasTimes || (day.code !== null && day.code !== code)) conflicts.push({ date, code: day.code, hasTimes });
    }
    return { dates, conflicts };
  }

  /** Sets the code on the range; returns the dates changed. */
  applyRange(from: string, to: string, code: ReportingTypeCode, overwrite: ReadonlySet<string> = new Set()): string[] {
    const plan = this.planRange(from, to, code);
    const conflicts = new Set(plan.conflicts.map((conflict) => conflict.date));
    const updatedAt = this.timestamp();
    const days: DayRecord[] = [];
    for (const date of plan.dates) {
      if (this.yearError(yearOf(date))) continue;
      const day = this.index.get(date);
      if (conflicts.has(date) && !overwrite.has(date)) continue;
      if (day?.code === code && day.intervals.length === 0) continue;
      days.push({ ...(day ?? dayRecord(date, null, [], '', updatedAt)), code, intervals: [], updatedAt });
    }
    if (days.length > 0) this.commit(days);
    return days.map((day) => day.date);
  }

  /** Saves the profile; returns its problems (nothing is saved then). */
  saveProfile(draft: Profile): string[] {
    const profile: Profile = { ...structuredClone(draft), updatedAt: this.timestamp() };
    const problems = validateProfile(profile);
    if (profile.userId !== this.userId) problems.push('The user ID cannot be changed.');
    if (problems.length > 0) return problems;
    if (compareProfiles(this.profile, profile).differences.length > 0) {
      this.record({ kind: 'profile', before: this.profile, after: profile });
      this.profile = profile;
      this.writeProfile();
      this.emit();
    }
    return [];
  }

  /** Dates with entries outside the employment period. */
  daysOutsideEmployment(): string[] {
    return [...this.index.values()]
      .filter((day) => !isEmptyDay(day) && !isEmployed(this.profile, day.date))
      .map((day) => day.date)
      .sort();
  }

  updateSettings(settings: Settings): void {
    this.settings = settings;
    this.emit();
  }

  /** A settings change made by the user, recorded for undo. */
  changeSettings(settings: Settings): void {
    const relevant = (value: Settings): string =>
      [value.csvSeparator, value.csvDecimalSeparator, value.dailyWarningHours].join();
    if (relevant(settings) !== relevant(this.settings)) {
      this.record({ kind: 'settings', before: this.settings, after: settings });
    }
    this.updateSettings(settings);
  }

  prepareImport(files: readonly ImportFile[]): ImportPlan {
    return planImport(files, {
      profile: this.profile,
      clock: this.clock(),
      options: this.settings,
      existingDays: (year) => this.years.get(year)?.days ?? [],
      unreadable: (year) => this.failedFiles.has(year),
    });
  }

  commitImport(plan: ImportPlan): void {
    if (plan.profile?.incomingWins) {
      this.clearHistory();
      this.profile = plan.profile.incoming;
      this.writeProfile();
    }
    const years = changedYears(plan);
    for (const year of years) this.replaceYear(year.year, year.days);
    if (this.ensureYears(years.map((year) => year.year))) this.writeProfile();
    this.emit();
  }

  private replaceYear(year: number, days: DayRecord[]): void {
    this.clearHistory();
    const header = this.years.get(year)?.header ?? emptyYear(this.userId, year).header;
    this.setYear({ header, days });
    this.writeYear(year);
  }

  private writeProfile(): void {
    this.enqueue('profile', async () => {
      try {
        await this.store.writeProfile(this.profile);
      } catch (error) {
        if (!(error instanceof FileChangedError)) throw error;
        if ((await this.mergeProfile()) === 'disk') this.external([PROFILE_FILE]);
        else await this.store.writeProfile(this.profile);
      }
    });
  }

  private writeYear(year: number): void {
    this.enqueue(`year:${year}`, async () => {
      const file = this.years.get(year);
      if (!file) return;
      try {
        await this.store.writeYear(file);
      } catch (error) {
        if (!(error instanceof FileChangedError)) throw error;
        const merged = await this.mergeYear(year);
        if (merged.changed) this.external([yearFileName(year)]);
        const current = this.years.get(year);
        if (merged.ahead && current) await this.store.writeYear(current);
      }
    });
  }

  /** Reads the profile again; the later one wins (§5.1). */
  private async mergeProfile(): Promise<MergeOutcome> {
    const disk = await this.store.readProfile(this.userId);
    if (!disk || disk.userId !== this.userId) return 'memory';
    const { incomingWins, differences } = compareProfiles(this.profile, disk);
    if (incomingWins) {
      this.clearHistory();
      this.profile = disk;
      return 'disk';
    }
    return differences.length > 0 ? 'memory' : 'same';
  }

  /** Reads a year again and merges it with memory as the incoming side. */
  private async mergeYear(year: number): Promise<{ changed: boolean; ahead: boolean }> {
    let disk: YearFile;
    try {
      disk = await this.store.readYear(this.userId, year);
    } catch (error) {
      if (error instanceof DataFileError) this.failedFiles.set(year, error);
      throw error;
    }
    const { days, summary } = mergeDays(disk.days, this.years.get(year)?.days ?? []);
    const changed = days.some((day) => {
      const current = this.index.get(day.date);
      return current !== day && (!current || canonicalJson(current) !== canonicalJson(day));
    });
    if (changed) {
      this.setYear({ header: this.years.get(year)?.header ?? disk.header, days });
      this.clearHistory();
      if (this.ensureYears([year])) this.writeProfile();
    }
    return { changed, ahead: summary.added.length + summary.updated.length + summary.conflicts.length > 0 };
  }

  private external(names: string[]): void {
    this.emit();
    const text = `Changes made in another window or on another machine were taken over (${names.join(', ')}).`;
    for (const listener of this.noticeListeners) listener(text);
  }

  /** Takes over files changed elsewhere (§5.1); concurrent calls share one run. */
  sync(): Promise<string[]> {
    this.syncing ??= new Promise<string[]>((resolve, reject) => {
      this.writes = this.writes.then(() => this.syncFiles().then(resolve, reject));
    }).finally(() => {
      this.syncing = undefined;
    });
    return this.syncing;
  }

  private async syncFiles(): Promise<string[]> {
    const taken: string[] = [];
    for (const name of await this.store.changedFiles(this.userId)) {
      try {
        if (name === PROFILE_FILE) {
          const outcome = await this.mergeProfile();
          if (outcome === 'disk') taken.push(name);
          else if (outcome === 'memory') this.writeProfile();
          continue;
        }
        const year = Number(YEAR_FILE_PATTERN.exec(name)?.[1]);
        if (this.failedFiles.has(year)) continue;
        const merged = await this.mergeYear(year);
        if (merged.changed) taken.push(name);
        if (merged.ahead) this.writeYear(year);
      } catch (error) {
        for (const listener of this.errorListeners) listener(error);
      }
    }
    if (taken.length > 0) this.external(taken);
    return taken;
  }

  hasYearData(year: number): boolean {
    return (this.years.get(year)?.days.length ?? 0) > 0;
  }

  /** OneDrive conflict copies in the user folder (§5.1). */
  async conflictCopies(): Promise<string[]> {
    return (await this.files()).filter((name) => CONFLICT_COPY_PATTERN.test(name));
  }

  async readConflictCopy(name: string): Promise<ImportFile> {
    return { name, text: await this.store.readText(this.userId, name) };
  }

  async deleteFile(name: string): Promise<void> {
    await this.writes;
    await this.store.deleteFile(this.userId, name);
  }
}
