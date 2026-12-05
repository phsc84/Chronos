/** Settings: local settings, data folder and sharing, CSV export, import (F6). */
import { errorMessage } from '../../domain/format.ts';
import { isDate, monthRange, parseDate, yearRange } from '../../domain/time.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { csvFileName, exportCsv } from '../../export/csv.ts';
import type { Settings } from '../../storage/settings.ts';
import { field, formActions } from '../components/Form.ts';
import { importPanel } from '../components/ImportPanel.ts';
import { dismissToast, showToast } from '../components/Notice.ts';
import { pageHead } from '../components/PageHead.ts';
import { download, h, replace, type Child } from '../dom.ts';
import { icon } from '../icons.ts';
import type { View } from './View.ts';

/** What the settings page needs from the setup, which owns the local settings. */
export interface ShellActions {
  saveSettings(settings: Settings): Promise<void>;
  downloadChanged?: () => void;
}

const SETTINGS_TOAST = 'settings-error';
const EXPORT_TOAST = 'export-error';

const card = (title: string, ...content: Child[]): HTMLElement =>
  h('section', { class: 'card' }, h('h2', null, title), content);

export class SettingsView implements View {
  readonly element: HTMLElement;
  private readonly app: ChronosApp;
  private readonly files = h('ul', { class: 'file-list' });
  /** Years with data when the file list was last refreshed. */
  private listed = '';
  private listing = 0;
  private readonly separator = h(
    'select',
    null,
    h('option', { value: ';' }, 'Semicolon (;)'),
    h('option', { value: ',' }, 'Comma (,)'),
  );
  private readonly decimal = h(
    'select',
    null,
    h('option', { value: '.' }, 'Point (9.2)'),
    h('option', { value: ',' }, 'Comma (9,2)'),
  );
  private readonly hours = h('input', { type: 'number', min: 1, max: 24, step: 0.5 });

  constructor(app: ChronosApp, actions: ShellActions) {
    this.app = app;
    this.element = pageHead(
      { eyebrow: 'Manage', title: 'Settings', description: 'Local settings, data folder, export and import.' },
      this.localSettings(actions),
      this.dataFolder(actions),
      this.exportSection(),
      card(
        'Import and merge',
        h(
          'p',
          null,
          'Import profile.json and YYYY.jsonl files, e.g. from a second machine, a backup or chronos-migrator (Time Logger v2.5). Newer days win; importing the same files again changes nothing.',
        ),
        importPanel(app),
      ),
    );
    this.update();
  }

  update(): void {
    const years = this.app
      .knownYears()
      .filter((year) => this.app.hasYearData(year))
      .join();
    if (years !== this.listed) void this.refreshFiles(years);
    this.showSettings();
  }

  destroy(): void {
    dismissToast(SETTINGS_TOAST);
    dismissToast(EXPORT_TOAST);
  }

  private showSettings(): void {
    const { csvSeparator, csvDecimalSeparator, dailyWarningHours } = this.app.settings;
    this.separator.value = csvSeparator;
    this.decimal.value = csvDecimalSeparator;
    if (this.hours.getAttribute('aria-invalid') !== 'true') this.hours.value = String(dailyWarningHours);
    this.hours.dataset.field = 'settings';
    this.hours.dataset.committed = this.hours.value;
  }

  private async refreshFiles(years: string): Promise<void> {
    this.listed = years;
    const listing = ++this.listing;
    try {
      const files = await this.app.files();
      if (listing === this.listing) {
        replace(this.files, files.length ? files.map((name) => h('li', null, name)) : h('li', null, 'No files yet.'));
      }
    } catch (error) {
      if (listing === this.listing) replace(this.files, h('li', null, errorMessage(error)));
    }
  }

  private localSettings(actions: ShellActions): HTMLFormElement {
    const { separator, decimal, hours } = this;
    const save = async (): Promise<void> => {
      const warningHours = Number(hours.value);
      if (!(warningHours >= 1 && warningHours <= 24)) {
        hours.setAttribute('aria-invalid', 'true');
        showToast({
          tone: 'error',
          key: SETTINGS_TOAST,
          text: 'Setting not saved: the warning threshold must be 1–24 hours.',
        });
        return;
      }
      hours.removeAttribute('aria-invalid');
      const settings: Settings = {
        ...this.app.settings,
        csvSeparator: separator.value === ',' ? ',' : ';',
        csvDecimalSeparator: decimal.value === ',' ? ',' : '.',
        dailyWarningHours: warningHours,
      };
      try {
        await actions.saveSettings(settings);
      } catch (error) {
        showToast({ tone: 'error', key: SETTINGS_TOAST, text: `Setting not saved: ${errorMessage(error)}` });
        return;
      }
      dismissToast(SETTINGS_TOAST);
      this.app.changeSettings(settings);
      showToast({ tone: 'success', key: SETTINGS_TOAST, text: 'Settings saved.' });
    };
    return h(
      'form',
      {
        class: 'card',
        novalidate: true,
        onchange: () => void save(),
        onsubmit: (event: Event) => event.preventDefault(),
      },
      h('h2', null, 'Local settings'),
      h(
        'p',
        { class: 'hint' },
        'Stored in this browser only; not part of the data files. Saved when you change a value.',
      ),
      h(
        'div',
        { class: 'form-row' },
        field('CSV separator', separator),
        field('CSV decimal separator', decimal),
        field('Warn above hours per day', hours),
      ),
    );
  }

  private dataFolder(actions: ShellActions): HTMLElement {
    const fallback = this.app.fallback;
    return card(
      'Data folder and sharing',
      h(
        'p',
        null,
        fallback
          ? 'Fallback mode: changes are saved as downloads.'
          : `Data folder: ${this.app.location} · user ${this.app.userId}`,
      ),
      fallback
        ? null
        : h(
            'p',
            { class: 'hint' },
            'The data always lies next to chronos.html. The browser shows Chronos only the folder names, not the full path. To move Chronos, move the whole folder; at the next start Chronos asks you to select it again.',
          ),
      h(
        'p',
        null,
        fallback
          ? `To pass your data on, send profile.json and the YYYY.jsonl files of user “${this.app.userId}”.`
          : `To pass your data on or back it up, send these files from chronos-data/${this.app.userId}/ (or the whole folder zipped):`,
      ),
      this.files,
      actions.downloadChanged
        ? formActions(
            h(
              'button',
              { type: 'button', onclick: actions.downloadChanged },
              icon('download'),
              'Download changed files',
            ),
          )
        : null,
      fallback
        ? null
        : h(
            'p',
            { class: 'hint' },
            'OneDrive: set the Chronos folder to “Always keep on this device”, so the files are available offline. OneDrive version history serves as the backup.',
          ),
    );
  }

  private exportSection(): HTMLElement {
    const today = parseDate(this.app.clock().today);
    const month = monthRange(today.year, today.month);
    const from = h('input', { type: 'date', value: month.from });
    const to = h('input', { type: 'date', value: month.to });
    const preset = (label: string, range: { from: string; to: string }): HTMLButtonElement =>
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            from.value = range.from;
            to.value = range.to;
          },
        },
        label,
      );
    return card(
      'CSV export',
      h(
        'div',
        { class: 'form-row' },
        field('From', from),
        field('To', to),
        preset('This month', month),
        preset('This year', yearRange(today.year)),
      ),
      formActions(
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            onclick: () => {
              if (!isDate(from.value) || !isDate(to.value) || from.value > to.value) {
                showToast({
                  tone: 'error',
                  key: EXPORT_TOAST,
                  text: 'Not exported: enter a valid period (from ≤ to).',
                });
                return;
              }
              const csv = exportCsv(this.app.profile, this.app.lookup, from.value, to.value, this.app.clock(), {
                separator: this.app.settings.csvSeparator,
                decimalSeparator: this.app.settings.csvDecimalSeparator,
              });
              download(csvFileName(this.app.userId, from.value, to.value), csv, 'text/csv;charset=utf-8');
              dismissToast(EXPORT_TOAST);
            },
          },
          icon('download'),
          'Export CSV',
        ),
      ),
    );
  }
}
