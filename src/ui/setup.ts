/** First start, data folder, user and profile creation (F1, §8.2, §8.3, §17.7). */
import type { Profile } from '../domain/model.ts';
import { defaultProfile } from '../domain/days.ts';
import { formatDateShort, formatScheduleDays, WEEKDAYS } from '../domain/format.ts';
import { userIdFromName } from '../domain/merge.ts';
import { clockAt, parseHhMm, toLocalIso, yearOf } from '../domain/time.ts';
import { planImport, type ImportPlan } from '../app/importPlan.ts';
import { ChronosApp } from '../app/useCases.ts';
import type { DataStore } from '../storage/DataStore.ts';
import { FallbackStore } from '../storage/fallbackStore.ts';
import {
  containsApp,
  createDataRoot,
  DATA_FOLDER,
  findDataRoot,
  FsAccessStore,
  isNotFound,
} from '../storage/fsAccessStore.ts';
import { PROFILE_FILE, parseProfile } from '../storage/serialization.ts';
import {
  loadDirHandle,
  loadDirLabel,
  loadSettings,
  saveDirHandle,
  saveDirLabel,
  saveSettings,
  type Settings,
} from '../storage/settings.ts';
import { field, fileButton, formActions, readFiles } from './components/Form.ts';
import { importSummary } from './components/ImportPanel.ts';
import { bulletList, errorNotice, FALLBACK_NOTICE, notice } from './components/Notice.ts';
import { topbar } from './components/Topbar.ts';
import { busy, download, h, replace, type Child } from './dom.ts';
import { appIconUrl, icon } from './icons.ts';
import { Shell } from './shell.ts';

const STEP_FOLDER = 'Data folder';
const STEP_START = 'Start';
const STEP_PROFILE = 'Profile';
const STEP_FILES = 'Files';
const STEP_REVIEW = 'Review';

type Path = 'files' | 'empty';

function stepsFor(path: Path | undefined, fallback: boolean): string[] {
  return [
    ...(fallback ? [] : [STEP_FOLDER]),
    STEP_START,
    ...(path === 'files' ? [STEP_FILES] : [STEP_PROFILE, STEP_REVIEW]),
  ];
}

function stepper(steps: readonly string[], current: string): HTMLOListElement {
  const index = steps.indexOf(current);
  return h(
    'ol',
    { class: 'setup-steps', 'aria-label': 'Setup steps' },
    steps.map((step, position) =>
      h(
        'li',
        {
          class: position < index ? 'done' : position === index ? 'current' : null,
          'aria-current': position === index ? 'step' : null,
        },
        h('span', { class: 'setup-step-mark', 'aria-hidden': 'true' }, String(position + 1)),
        h('span', null, step),
        position < index ? h('span', { class: 'visually-hidden' }, ' (done)') : null,
      ),
    ),
  );
}

const setupNav = (back: () => void, primary: HTMLElement): HTMLDivElement =>
  h(
    'div',
    { class: 'form-actions setup-nav' },
    h('button', { type: 'button', onclick: back }, icon('chevronLeft'), 'Back'),
    primary,
  );

const FOLDER_TIMEOUT = 3_000;

/** Rejects with `NotFoundError` if the folder doesn't answer within 3 s. */
function withTimeout<T>(promise: Promise<T>, ms = FOLDER_TIMEOUT): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException('The data folder doesn’t respond.', 'NotFoundError')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

interface StartContext {
  store: DataStore;
  users: string[];
  fallback?: FallbackStore;
  /** Content above the choices (fallback mode: loading files). */
  intro?: () => Child;
}

interface Draft {
  path?: Path;
  userId: string;
  displayName: string;
  birthDate: string;
  dailyTarget: string;
  workingDays: number[];
  percentage: number;
  vacation: { fromAge: number; days: number }[];
}

interface ScreenStep {
  steps: string[];
  current: string;
}

export class Setup {
  private readonly root: HTMLElement;
  private settings!: Settings;
  /** Chronos is opened only once. */
  private opened = false;

  constructor(root: HTMLElement) {
    this.root = root;
  }

  async start(): Promise<void> {
    try {
      this.settings = await loadSettings();
      if (typeof window.showDirectoryPicker !== 'function') {
        this.fallbackStart('This browser has no access to local folders (File System Access API).');
        return;
      }
      const handle = await loadDirHandle().catch(() => undefined);
      const label = await loadDirLabel().catch(() => undefined);
      if (!handle) {
        this.welcome();
        return;
      }
      let permission: PermissionState;
      try {
        permission = await withTimeout(handle.queryPermission({ mode: 'readwrite' }));
      } catch (error) {
        if (!isNotFound(error)) throw error;
        this.folderMissing(label ?? handle.name);
        return;
      }
      if (permission === 'granted') await this.openFolder(handle, label);
      else this.resume(handle, label);
    } catch (error) {
      this.screen(null, 'Chronos couldn’t start', errorNotice(error));
    }
  }

  private folderMissing(label: string): void {
    this.welcome(
      notice(
        'warning',
        `The data folder “${label}” wasn't found; it may have been moved, renamed or deleted. Select the folder in which chronos.html is saved now.`,
      ),
    );
  }

  /** A setup screen; focuses its first input, else its primary button, else its first button. */
  private screen(step: ScreenStep | null, title: string, ...content: Child[]): void {
    replace(
      this.root,
      h(
        'div',
        null,
        topbar(),
        h(
          'main',
          { class: 'setup', id: 'main' },
          h(
            'div',
            { class: 'setup-hero' },
            h('img', { class: 'setup-icon', src: appIconUrl(), alt: '' }),
            h(
              'div',
              null,
              step ? h('p', { class: 'workspace-eyebrow' }, 'Welcome') : null,
              h('p', { class: 'setup-brand' }, 'Chronos'),
              h('p', { class: 'tagline' }, 'Working-time logger'),
            ),
          ),
          step ? stepper(step.steps, step.current) : null,
          h('h1', { class: 'setup-title' }, title),
          content,
        ),
      ),
    );
    const main = this.root.querySelector('main');
    (
      main?.querySelector('input') ??
      main?.querySelector<HTMLElement>('button.primary:not(:disabled)') ??
      main?.querySelector('button')
    )?.focus();
  }

  private step(context: StartContext, draft: Draft, current: string): ScreenStep {
    return { steps: stepsFor(draft.path, !!context.fallback), current };
  }

  private welcome(message?: Child): void {
    this.screen(
      { steps: stepsFor(undefined, false), current: STEP_FOLDER },
      'Select the Chronos folder',
      h(
        'p',
        null,
        'Select the folder that contains chronos.html. Chronos keeps its data next to it in the subfolder “chronos-data” and creates it if needed.',
      ),
      message,
      formActions(
        h(
          'button',
          { type: 'button', class: 'primary large', onclick: () => void this.pickFolder() },
          icon('folder'),
          'Select Chronos folder',
        ),
      ),
    );
  }

  /** A later start: the browser asks once per session for the folder. */
  private resume(handle: FileSystemDirectoryHandle, label: string | undefined): void {
    const output = h('div');
    this.screen(
      null,
      this.settings.displayName ? `Welcome, ${this.settings.displayName}!` : 'Welcome!',
      h(
        'p',
        null,
        `Your browser asks once per session whether Chronos may use your data folder “${label ?? handle.name}”.`,
      ),
      output,
      formActions(
        h(
          'button',
          {
            type: 'button',
            class: 'primary large',
            onclick: busy(async () => {
              try {
                if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') {
                  await this.openFolder(handle, label);
                } else {
                  replace(
                    output,
                    notice(
                      'warning',
                      'Chronos can’t open your data without access to the folder. Click “Open Chronos” and allow it.',
                    ),
                  );
                }
              } catch (error) {
                if (isNotFound(error)) await this.openFolder(handle, label);
                else replace(output, errorNotice(error));
              }
            }),
          },
          'Open Chronos',
        ),
      ),
    );
  }

  private async pickFolder(): Promise<void> {
    let folder: FileSystemDirectoryHandle;
    try {
      folder = await window.showDirectoryPicker!({ id: 'chronos', mode: 'readwrite' });
    } catch (error) {
      const name = (error as { name?: string }).name;
      if (name === 'AbortError') return;
      if (name === 'SecurityError' || name === 'NotAllowedError')
        this.fallbackStart('Folder access is blocked in this browser.');
      else this.welcome(errorNotice(error));
      return;
    }
    try {
      if (!(await containsApp(folder))) {
        this.welcome(
          notice(
            'warning',
            `“${folder.name}” doesn't contain chronos.html. Select the folder in which chronos.html is saved.`,
          ),
        );
        return;
      }
      const state = await findDataRoot(folder);
      if (state.kind === 'root') {
        await this.useDataRoot(state.root, folder);
      } else if (state.kind === 'unmarked') {
        this.welcome(
          notice(
            'warning',
            `“${folder.name}” contains a folder “${DATA_FOLDER}” without the marker file chronos.json. Chronos doesn't use it automatically, so it never writes into an unrelated folder. Rename that folder and select “${folder.name}” again.`,
          ),
        );
      } else {
        await this.useDataRoot(await createDataRoot(folder, toLocalIso(new Date())), folder);
      }
    } catch (error) {
      this.welcome(errorNotice(error));
    }
  }

  /** Remembers the data root and its label, then opens it. */
  private async useDataRoot(root: FileSystemDirectoryHandle, folder: FileSystemDirectoryHandle): Promise<void> {
    const label = `…\\${folder.name}\\${root.name}`;
    await saveDirHandle(root).catch((error: unknown) => console.warn('The data folder could not be remembered', error));
    await saveDirLabel(label).catch(() => undefined);
    await this.openFolder(root, label);
  }

  private async openFolder(root: FileSystemDirectoryHandle, label: string | undefined): Promise<void> {
    try {
      const store = new FsAccessStore(root, label);
      const users = await withTimeout(store.listUsers());
      if (this.settings.userId && users.includes(this.settings.userId)) {
        await this.openUser(store, this.settings.userId);
      } else {
        this.startStep({ store, users }, this.newDraft());
      }
    } catch (error) {
      if (isNotFound(error)) this.folderMissing(label ?? root.name);
      else this.welcome(errorNotice(error));
    }
  }

  private fallbackStart(reason: string): void {
    const store = new FallbackStore((name, text) => download(name, text, 'application/json'));
    this.startStep(
      {
        store,
        users: [],
        fallback: store,
        intro: () => {
          const output = h('div');
          const button = fileButton(
            { multiple: true, accept: '.json,.jsonl', 'aria-label': 'Your data files' },
            output,
            async (picked) => {
              const { files, rejected } = await readFiles(picked);
              if (rejected.length) throw new Error(rejected.map((file) => `${file.name}: ${file.reason}`).join('; '));
              const users = store.load(files);
              if (users.length === 1 && users[0]) {
                await this.openUser(store, users[0], store);
                return null;
              }
              return [h('p', null, 'Several users found. Open:'), this.userButtons(store, users, store)];
            },
          );
          return [
            notice('warning', reason, FALLBACK_NOTICE),
            h('h2', null, 'Load your data'),
            button,
            output,
            h('h2', null, 'Or create a new profile'),
          ];
        },
      },
      this.newDraft(),
    );
  }

  private newDraft(): Draft {
    return {
      userId: '',
      displayName: '',
      birthDate: '',
      dailyTarget: '08:24',
      workingDays: [1, 2, 3, 4, 5],
      percentage: 100,
      vacation: [
        { fromAge: 0, days: 25 },
        { fromAge: 40, days: 28 },
        { fromAge: 50, days: 30 },
      ],
    };
  }

  private startStep(context: StartContext, draft: Draft): void {
    const choice = (path: Path, title: string, text: string): HTMLButtonElement =>
      h(
        'button',
        {
          type: 'button',
          class: 'setup-choice',
          onclick: () => {
            draft.path = path;
            if (path === 'files') this.filesStep(context, draft);
            else this.profileStep(context, draft);
          },
        },
        h('b', null, title),
        h('span', null, text),
        icon('chevronRight'),
      );
    const hasUsers = context.users.length > 0;
    this.screen(
      this.step(context, draft, STEP_START),
      context.intro ? 'Load or create a profile' : hasUsers ? 'Open or create a profile' : 'Create your profile',
      context.intro?.(),
      hasUsers
        ? [
            h('h2', null, 'Open an existing profile'),
            this.userButtons(context.store, context.users, context.fallback),
            h('h2', null, 'Or create a new profile'),
          ]
        : null,
      context.intro || hasUsers ? null : h('p', null, 'How do you want to start?'),
      h(
        'div',
        { class: 'setup-choices' },
        context.fallback
          ? null
          : choice(
              'files',
              'Load Chronos files',
              'Takes profile.json and the YYYY.jsonl files, e.g. made by chronos-migrator from a Time Logger v2.5 workbook. You check them before they are saved.',
            ),
        choice('empty', 'Start with an empty profile', 'Enter your name, birth date, daily target and vacation days.'),
      ),
    );
  }

  private userButtons(store: DataStore, users: readonly string[], fallback?: FallbackStore): HTMLDivElement {
    return formActions(
      users.map((userId) =>
        h('button', { type: 'button', onclick: busy(() => this.openUser(store, userId, fallback)) }, userId),
      ),
    );
  }

  private profileStep(context: StartContext, draft: Draft): void {
    const name = h('input', { type: 'text', required: true, autocomplete: 'name', value: draft.displayName });
    const birthDate = h('input', { type: 'date', required: true, value: draft.birthDate });
    const dailyTarget = h('input', { type: 'text', required: true, value: draft.dailyTarget, size: 6 });
    const days = WEEKDAYS.map((label, index) => ({
      day: index + 1,
      label,
      box: h('input', { type: 'checkbox', checked: draft.workingDays.includes(index + 1) }),
    }));
    const percentage = h('input', {
      type: 'number',
      min: 1,
      max: 100,
      step: 'any',
      required: true,
      value: String(draft.percentage),
      size: 4,
    });
    const brackets = draft.vacation.map((bracket) => ({
      age: h('input', { type: 'number', min: 0, step: 1, value: String(bracket.fromAge), 'aria-label': 'From age' }),
      days: h('input', { type: 'number', min: 0, step: 0.5, value: String(bracket.days), 'aria-label': 'Days' }),
    }));
    const errors = h('div');
    const read = (): void => {
      draft.displayName = name.value.trim();
      draft.birthDate = birthDate.value;
      draft.dailyTarget = dailyTarget.value.trim();
      draft.workingDays = days.filter((day) => day.box.checked).map((day) => day.day);
      draft.percentage = Number(percentage.value);
      draft.vacation = brackets.map((bracket) => ({
        fromAge: Number(bracket.age.value),
        days: Number(bracket.days.value),
      }));
    };
    const form = h(
      'form',
      { class: 'setup-form', novalidate: true },
      field('Name', name),
      field('Birth date', birthDate, 'Your age decides the vacation days.'),
      field(
        'Daily target (HH:MM)',
        dailyTarget,
        'E.g. 08:24 for 42 hours a week. Different hours per day are entered in Profile.',
      ),
      h(
        'fieldset',
        null,
        h('legend', null, 'Working days'),
        days.map((day) => h('label', { class: 'inline' }, day.box, ` ${day.label}`)),
      ),
      field('Employment level (%)', percentage, '100 for full time; it scales the vacation days.'),
      h(
        'fieldset',
        null,
        h('legend', null, 'Vacation days per year at 100 %'),
        brackets.map((bracket) =>
          h(
            'div',
            { class: 'form-row' },
            h('label', null, 'From age ', bracket.age),
            h('label', null, ' days ', bracket.days),
          ),
        ),
      ),
      errors,
      setupNav(
        () => {
          read();
          this.startStep(context, draft);
        },
        h('button', { type: 'submit', class: 'primary' }, 'Next', icon('chevronRight')),
      ),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      read();
      const problems: string[] = [];
      if (!draft.displayName) problems.push('Enter your name.');
      if (!draft.birthDate) problems.push('Enter your birth date.');
      const target = parseHhMm(draft.dailyTarget);
      if (target === null || target <= 0) problems.push('Enter the daily target as HH:MM, e.g. 08:24.');
      if (draft.workingDays.length === 0) problems.push('Select at least one working day.');
      if (!(draft.percentage > 0 && draft.percentage <= 100)) problems.push('Enter the employment level as 1–100 %.');
      if (problems.length) {
        replace(errors, notice('error', bulletList(problems)));
        return;
      }
      draft.userId = userIdFromName(draft.displayName, context.users);
      this.reviewProfile(context, draft);
    });
    this.screen(this.step(context, draft, STEP_PROFILE), 'Your profile', form);
  }

  private filesStep(context: StartContext, draft: Draft): void {
    let loaded: { profile: Profile; plan: ImportPlan } | undefined;
    const output = h('div');
    const create = h(
      'button',
      {
        type: 'button',
        class: 'primary',
        disabled: true,
        onclick: busy(async () => {
          if (!loaded) return;
          try {
            const app = await ChronosApp.create(context.store, loaded.profile, this.settings);
            app.commitImport(loaded.plan);
            await app.flush();
            await this.mount(app, context.fallback);
          } catch (error) {
            replace(output, errorNotice(error));
          }
        }),
      },
      'Create profile',
    );
    const button = fileButton(
      { multiple: true, accept: '.json,.jsonl', 'aria-label': 'Chronos files' },
      output,
      async (picked) => {
        loaded = undefined;
        create.disabled = true;
        const { files, rejected } = await readFiles(picked);
        const profileFile = files.find((file) => file.name === PROFILE_FILE);
        if (!profileFile) throw new Error('Select profile.json together with the YYYY.jsonl files.');
        const profile = parseProfile(profileFile.text);
        if (context.users.includes(profile.userId)) {
          throw new Error(
            `This folder already has the profile “${profile.userId}”. Open it and import the files in Settings, “Import and merge”.`,
          );
        }
        const plan = planImport(
          files.filter((file) => file !== profileFile),
          {
            profile,
            clock: clockAt(new Date()),
            options: this.settings,
            existingDays: () => [],
            unreadable: () => false,
          },
        );
        plan.rejected.push(...rejected);
        loaded = { profile, plan };
        create.disabled = plan.rejected.length > 0;
        return [
          notice(
            plan.rejected.length ? 'warning' : 'success',
            `Profile “${profile.userId}” (${profile.displayName || 'no name'}).`,
          ),
          importSummary(plan),
        ];
      },
    );
    this.screen(
      this.step(context, draft, STEP_FILES),
      'Your Chronos files',
      h(
        'p',
        null,
        'Select profile.json and the YYYY.jsonl files, e.g. made by chronos-migrator from your Time Logger v2.5 workbook. Nothing is saved before you confirm.',
      ),
      button,
      output,
      setupNav(() => this.startStep(context, draft), create),
    );
  }

  private baseProfile(draft: Draft): Profile {
    const now = toLocalIso(new Date());
    return {
      ...defaultProfile({
        userId: draft.userId,
        displayName: draft.displayName,
        birthDate: draft.birthDate,
        dailyTarget: draft.dailyTarget,
        workingDays: draft.workingDays,
        percentage: draft.percentage,
        year: yearOf(now),
        updatedAt: now,
      }),
      vacationEntitlement: draft.vacation,
    };
  }

  private reviewProfile(context: StartContext, draft: Draft): void {
    const profile = this.baseProfile(draft);
    const output = h('div');
    const create = h(
      'button',
      {
        type: 'button',
        class: 'primary',
        onclick: busy(async () => {
          try {
            await this.mount(await ChronosApp.create(context.store, profile, this.settings), context.fallback);
          } catch (error) {
            replace(output, errorNotice(error));
          }
        }),
      },
      'Create profile',
    );
    const item = (label: string, value: string): HTMLElement[] => [h('dt', null, label), h('dd', null, value)];
    this.screen(
      this.step(context, draft, STEP_REVIEW),
      'Check your profile',
      h('p', null, 'Nothing has been saved yet. Go back to change anything.'),
      h(
        'dl',
        { class: 'setup-summary' },
        item('Name', profile.displayName),
        item('User ID', profile.userId),
        item('Birth date', formatDateShort(profile.birthDate)),
        item(
          'Working hours',
          `${profile.schedule.map((entry) => formatScheduleDays(entry.days)).join('')} (${draft.percentage} %)`,
        ),
        item(
          'Vacation days',
          profile.vacationEntitlement.map((bracket) => `${bracket.days} from age ${bracket.fromAge}`).join(', '),
        ),
      ),
      output,
      setupNav(() => this.profileStep(context, draft), create),
    );
  }

  private async openUser(store: DataStore, userId: string, fallback?: FallbackStore): Promise<void> {
    try {
      await this.mount(await ChronosApp.open(store, userId, this.settings), fallback);
    } catch (error) {
      if (this.opened) return;
      this.screen(
        null,
        'Your profile couldn’t be opened',
        errorNotice(error),
        formActions(h('button', { type: 'button', onclick: () => location.reload() }, 'Start again')),
      );
    }
  }

  private async mount(app: ChronosApp, fallback?: FallbackStore): Promise<void> {
    if (this.opened) return;
    this.opened = true;
    try {
      await this.openShell(app, fallback);
    } catch (error) {
      this.opened = false;
      throw error;
    }
  }

  private async openShell(app: ChronosApp, fallback?: FallbackStore): Promise<void> {
    const remember = async (): Promise<void> => {
      this.settings = { ...this.settings, userId: app.userId, displayName: app.profile.displayName };
      await saveSettings(this.settings);
      app.updateSettings(this.settings);
    };
    await remember();
    app.subscribe(() => {
      if (app.profile.displayName !== this.settings.displayName) void remember();
    });
    const shell = new Shell(
      app,
      {
        saveSettings: async (settings) => {
          this.settings = settings;
          await saveSettings(settings);
        },
        ...(fallback ? { downloadChanged: () => fallback.downloadChanged() } : {}),
      },
      fallback,
    );
    replace(this.root, shell.element);
  }
}
