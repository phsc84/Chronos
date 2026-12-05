/** Top bar, navigation rail, notices, toasts and routing (§17.3, §17.6). */
import { errorMessage, formatDateLong } from '../domain/format.ts';
import { hasChanges } from '../app/importPlan.ts';
import type { ChronosApp } from '../app/useCases.ts';
import type { FallbackStore } from '../storage/fallbackStore.ts';
import { DataFileError, formatProblem } from '../storage/serialization.ts';
import { importActions } from './components/ImportPanel.ts';
import {
  bulletList,
  errorNotice,
  FALLBACK_NOTICE,
  notice,
  TOAST_EVENT,
  type Toast,
  type Tone,
} from './components/Notice.ts';
import { refreshAccount, topbar } from './components/Topbar.ts';
import { h, replace, type Child } from './dom.ts';
import { icon, type IconName } from './icons.ts';
import { parseRoute, routeHash, type Route } from './routes.ts';
import { OverviewView } from './views/OverviewView.ts';
import { ProfileView } from './views/ProfileView.ts';
import { ReportView } from './views/ReportView.ts';
import { SettingsView, type ShellActions } from './views/SettingsView.ts';
import type { View } from './views/View.ts';
import { YearView } from './views/YearView.ts';

const NAVIGATION: [string, [Route['view'], string, IconName][]][] = [
  [
    'Time',
    [
      ['report', 'Report times', 'today'],
      ['year', 'Year', 'year'],
      ['overview', 'Overview', 'overview'],
    ],
  ],
  [
    'Manage',
    [
      ['profile', 'Profile', 'profile'],
      ['settings', 'Settings', 'settings'],
    ],
  ],
];

const MINUTE = 60_000;
const MIDNIGHT_CHECK = 5_000;
/** A longer pause means the computer slept or Chronos was closed (F4). */
const SLEEP = 300_000;
const TOAST_DURATION = 6_000;

export class Shell {
  readonly element: HTMLElement;
  private readonly app: ChronosApp;
  private readonly actions: ShellActions;
  private readonly fallback: FallbackStore | undefined;
  private readonly main = h('main', { id: 'main', class: 'workspace-content', tabIndex: -1 });
  private readonly links = new Map<string, HTMLAnchorElement>();
  private readonly menuButton = h(
    'button',
    { type: 'button', class: 'workspace-mobile-menu', 'aria-expanded': 'false', 'aria-controls': 'workspace-rail' },
    icon('menu'),
    h('span', null, 'Menu'),
  );
  private readonly notices = h('div', { 'aria-live': 'polite' });
  private readonly fallbackNotice = h('div');
  private readonly transient = h('div', { class: 'transient' });
  private readonly page = h('div', { class: 'workspace-page' });
  private view: View | undefined;
  private shownHash = '';
  private readonly keyed = new Map<string, HTMLElement>();

  constructor(app: ChronosApp, actions: ShellActions, fallback?: FallbackStore) {
    this.app = app;
    this.actions = actions;
    this.fallback = fallback;
    const rail = h(
      'nav',
      {
        id: 'workspace-rail',
        class: 'workspace-rail',
        'aria-label': 'Views',
        onclick: (event: Event) => {
          if ((event.target as Element).closest('a')) this.setMenu(false);
        },
      },
      NAVIGATION.map(([group, items]) => {
        const id = `rail-${group.toLowerCase()}`;
        return [
          h('p', { class: 'rail-group', id }, group),
          h(
            'ul',
            { 'aria-labelledby': id },
            items.map(([view, label, name]) => h('li', null, this.link(view, label, name))),
          ),
        ];
      }),
    );
    replace(this.main, h('div', { class: 'notices-wrap' }, this.fallbackNotice, this.notices), this.page);
    const header = topbar({
      name: app.profile.displayName,
      userId: app.userId,
      fallback: app.fallback,
      location: app.location,
    });
    this.element = h(
      'div',
      null,
      h(
        'a',
        {
          href: '#main',
          class: 'skip-link',
          onclick: (event: Event) => {
            event.preventDefault();
            this.main.focus();
          },
        },
        'Skip to content',
      ),
      h(
        'div',
        { class: 'workspace-header-wrap' },
        header,
        h('div', { class: 'workspace-mobile-row' }, this.menuButton),
      ),
      h(
        'div',
        { class: 'app-shell' },
        rail,
        h('button', {
          type: 'button',
          class: 'workspace-menu-backdrop',
          tabIndex: -1,
          'aria-hidden': 'true',
          onclick: () => this.setMenu(false),
        }),
        this.main,
      ),
      this.transient,
    );
    this.menuButton.addEventListener('click', () =>
      this.setMenu(this.menuButton.getAttribute('aria-expanded') !== 'true'),
    );

    const refresh = (): void => {
      refreshAccount(header, app.profile.displayName, app.userId, new Date());
      this.view?.update();
    };
    const sync = (): void => {
      if (!document.hidden) void app.sync();
    };
    app.subscribe(refresh);
    app.onError((error) => this.notify({ tone: 'error', text: `Saving failed: ${errorMessage(error)}` }));
    app.onNotice((text) => this.notify({ tone: 'info', text }));
    window.addEventListener('hashchange', () => this.route());
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('keydown', (event) => this.onUndoKey(event));
    document.addEventListener(TOAST_EVENT, (event) => {
      const detail = (event as CustomEvent<Toast | { key: string }>).detail;
      if ('tone' in detail) this.notify(detail);
      else this.keyed.get(detail.key)?.remove();
    });
    setInterval(() => {
      refresh();
      sync();
    }, MINUTE);

    // A check-in still running at midnight is split; after a sleep it is a missing check-out instead.
    let lastDay = app.clock().today;
    let lastCheck = Date.now();
    setInterval(() => {
      const now = Date.now();
      const { today } = app.clock();
      if (today !== lastDay && now - lastCheck < SLEEP && app.continueAfterMidnight(lastDay)) {
        this.notify({
          tone: 'info',
          text: `Still checked in at midnight: ${formatDateLong(lastDay)} ends at 24:00, today continues from 0:00.`,
        });
      }
      lastDay = today;
      lastCheck = now;
    }, MIDNIGHT_CHECK);

    window.addEventListener('beforeunload', (event) => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (app.saving || this.view?.unsaved?.() || (fallback?.dirtyFiles().length ?? 0) > 0) event.preventDefault();
    });
    if (fallback) {
      fallback.onChange(() => this.renderFallback());
      this.renderFallback();
    }
    for (const [year, error] of app.failedFiles) {
      const problems = error instanceof DataFileError ? error.problems.map(formatProblem) : [errorMessage(error)];
      this.notices.append(
        notice(
          'error',
          `${year}.jsonl couldn't be read completely. It is not overwritten; changes in ${year} can't be saved until the file is fixed.`,
          bulletList(problems.slice(0, 10)),
        ),
      );
    }
    void this.checkConflictCopies();
    this.route();
  }

  private link(view: string, label: string, name: IconName): HTMLAnchorElement {
    const link = h('a', { href: `#/${view}`, title: label }, icon(name), h('span', null, label));
    this.links.set(view, link);
    return link;
  }

  private setMenu(open: boolean): void {
    this.element.classList.toggle('mobile-menu-open', open);
    this.menuButton.setAttribute('aria-expanded', String(open));
  }

  /** A toast in the lower right corner; info and success vanish after 6 s. */
  notify(toast: Toast, vanish = toast.tone === 'info' || toast.tone === 'success'): HTMLElement {
    const element = notice(
      toast.tone,
      h(
        'div',
        { class: 'notice-body' },
        h('p', null, toast.text),
        toast.details?.length ? bulletList(toast.details) : null,
      ),
      h(
        'button',
        { type: 'button', class: 'workspace-icon', 'aria-label': 'Dismiss', onclick: () => element.remove() },
        icon('clear'),
      ),
    );
    if (toast.tone !== 'error') element.setAttribute('role', 'status');
    if (toast.key) {
      this.keyed.get(toast.key)?.remove();
      this.keyed.set(toast.key, element);
    }
    this.transient.append(element);
    if (vanish) setTimeout(() => element.remove(), TOAST_DURATION);
    return element;
  }

  /** Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z (§17.8). */
  private onUndoKey(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== 'z' && key !== 'y')) return;
    const target = event.target;
    if (key === 'z' && !event.shiftKey && this.view?.discard?.()) {
      event.preventDefault();
      this.notify({ tone: 'info', key: 'undo', text: 'Undone: the change that couldn’t be saved' });
      return;
    }
    if (
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement &&
        (!target.dataset.field || target.value !== (target.dataset.committed ?? '')))
    ) {
      return;
    }
    event.preventDefault();
    const redo = key === 'y' || event.shiftKey;
    const result = redo ? this.app.redo() : this.app.undo();
    if (result?.kind === 'settings') {
      this.actions
        .saveSettings(this.app.settings)
        .catch((error: unknown) =>
          this.notify({ tone: 'error', text: `Saving the settings failed: ${errorMessage(error)}` }),
        );
    }
    const what = result
      ? result.kind === 'days'
        ? result.dates.length === 1 && result.dates[0]
          ? formatDateLong(result.dates[0])
          : `${result.dates.length} days`
        : `${result.kind} change`
      : '';
    this.notify({
      tone: 'info',
      key: 'undo',
      text: result ? `${redo ? 'Redone' : 'Undone'}: ${what}` : `Nothing to ${redo ? 'redo' : 'undo'}.`,
    });
  }

  private renderFallback(): void {
    const dirty = this.fallback?.dirtyFiles() ?? [];
    replace(
      this.fallbackNotice,
      notice(
        'warning',
        FALLBACK_NOTICE,
        dirty.length
          ? h(
              'p',
              null,
              h('strong', null, `Unsaved changes in ${dirty.map((file) => file.name).join(', ')}. `),
              h(
                'button',
                { type: 'button', class: 'primary', onclick: () => this.fallback?.downloadChanged() },
                'Download changed files',
              ),
            )
          : 'All changes downloaded.',
      ),
    );
  }

  /** Offers to merge OneDrive conflict copies found at start (§5.1). */
  private async checkConflictCopies(): Promise<void> {
    const copies = await this.app.conflictCopies().catch(() => []);
    for (const name of copies) {
      const box = h('div');
      const title = `OneDrive conflict copy found: ${name}.`;
      const show = (message: { tone: Tone; text: string } | undefined, ...content: Child[]): void =>
        replace(
          box,
          notice(
            message?.tone ?? 'warning',
            message?.tone === 'success' ? message.text : title,
            message?.tone === 'error' ? message.text : null,
            ...content,
          ),
        );
      try {
        show(
          undefined,
          ...(await importActions({
            plan: async () => this.app.prepareImport([await this.app.readConflictCopy(name)]),
            canApply: (plan) => plan.rejected.length === 0,
            action: 'Merge and delete',
            blocked: 'It can’t be merged.',
            apply: async (plan) => {
              if (hasChanges(plan)) {
                this.app.commitImport(plan);
                await this.app.flush();
              }
              await this.app.deleteFile(name);
              return `${name} merged and deleted.`;
            },
            show,
          })),
        );
      } catch (error) {
        show({ tone: 'error', text: errorMessage(error) });
      }
      this.notices.append(box);
    }
  }

  private route(): void {
    if (
      this.view?.unsaved?.() &&
      location.hash !== this.shownHash &&
      !window.confirm('Discard the unsaved changes of this page?')
    ) {
      history.replaceState(null, '', this.shownHash);
      return;
    }
    const route = parseRoute(location.hash, this.app.clock().today, this.app.navigationRange());
    const hash = routeHash(route);
    if (hash !== location.hash) history.replaceState(null, '', hash);
    this.shownHash = hash;
    this.view?.destroy?.();
    this.view = undefined;
    let view: View;
    try {
      view = this.createView(route);
    } catch (error) {
      replace(this.page, errorNotice(error));
      return;
    }
    this.view = view;
    replace(this.page, view.element);
    for (const [name, link] of this.links) {
      link.classList.toggle('active', name === route.view);
      if (name === route.view) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  private createView(route: Route): View {
    switch (route.view) {
      case 'year':
        return new YearView(this.app, route.year, route.month);
      case 'overview':
        return new OverviewView(this.app);
      case 'profile':
        return new ProfileView(this.app);
      case 'settings':
        return new SettingsView(this.app, this.actions);
      case 'report':
        return new ReportView(this.app, route.week);
    }
  }
}
