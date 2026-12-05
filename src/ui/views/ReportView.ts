/** Report times: the day grid of one week with check-in/out and the week figures (F4, F6). */
import type { Clock, Issue } from '../../domain/model.ts';
import { balanceUntil, totals, workedSeconds } from '../../domain/calculations.ts';
import { intervalMinutes } from '../../domain/days.ts';
import { formatClock, formatDateLong, formatDateShort, formatDays, formatDuration } from '../../domain/format.ts';
import { addDays, formatHhMm, isoWeek, weekStart, yearOf } from '../../domain/time.ts';
import { parseTimeInput } from '../../domain/timeInput.ts';
import { vacationYear } from '../../domain/vacation.ts';
import type { ChronosApp } from '../../app/useCases.ts';
import { legend } from '../components/CodeSelect.ts';
import { DayGrid, gridHint } from '../components/DayGrid.ts';
import { notice, showToast } from '../components/Notice.ts';
import { navArrow, pageHead } from '../components/PageHead.ts';
import { openRangeDialog } from '../components/RangeDialog.ts';
import { h, replace } from '../dom.ts';
import { icon } from '../icons.ts';
import { reportHash, weekStepHash } from '../routes.ts';
import type { View } from './View.ts';

interface FigureRow {
  label: string;
  value: string;
  hint?: string;
  tone?: 'negative' | 'warning';
}

export class ReportView implements View {
  readonly element: HTMLElement;
  private readonly app: ChronosApp;
  /** The current week, with check-in/out. */
  private readonly current: boolean;
  private readonly monday: string;
  private readonly sunday: string;
  private readonly grid: DayGrid;
  private readonly status = h('p', { class: 'today-status', role: 'status' });
  private readonly clockValue = h('span', { class: 'check-clock-value' });
  private readonly clockLabel = h('span', { class: 'check-clock-label' });
  private readonly button = h('button', { type: 'button', class: 'check-button' });
  private readonly card: HTMLElement;
  private readonly missing = h('div');
  private readonly summary = h('div');
  private readonly figures = h('dl', { class: 'figures' });
  private readonly alert = h('p', { class: 'visually-hidden', role: 'alert' });
  private today: string;
  private readonly legend = legend();
  private readonly wide = window.matchMedia('(min-width: 1700px)');
  private readonly onWidth = (): void => {
    this.legend.open = this.wide.matches;
  };
  private ticker: number | undefined;

  constructor(app: ChronosApp, week?: string) {
    this.app = app;
    const clock = app.clock();
    this.today = clock.today;
    this.current = week === undefined;
    this.monday = week ?? weekStart(this.today);
    this.sunday = addDays(this.monday, 6);
    this.grid = new DayGrid(app, this.monday, this.sunday);
    this.button.addEventListener('click', () => this.toggle());
    const openRange = (): void => openRangeDialog(app, { from: this.monday, to: this.sunday });
    this.card = this.current
      ? h(
          'div',
          { class: 'check-card' },
          h('div', { class: 'check-clock', 'aria-hidden': 'true' }, this.clockValue, this.clockLabel),
          h(
            'div',
            { class: 'check-body' },
            this.status,
            this.button,
            this.alert,
            h(
              'div',
              { class: 'check-range' },
              h('p', null, 'Several days at once?'),
              h(
                'button',
                { type: 'button', class: 'check-range-button', onclick: openRange },
                icon('range'),
                'Set a date range…',
              ),
            ),
          ),
          this.figures,
          this.legend,
        )
      : h(
          'section',
          { class: 'check-card', 'aria-label': 'Week figures' },
          h(
            'div',
            { class: 'week-summary' },
            this.figures,
            h('a', { href: reportHash(), class: 'workspace-secondary' }, icon('today'), 'Go to current week'),
          ),
          this.legend,
        );
    this.legend.classList.add('legend--inline');
    this.onWidth();
    this.wide.addEventListener('change', this.onWidth);
    const range = app.navigationRange(clock);
    this.element = pageHead(
      {
        eyebrow: 'Report times',
        title: `Week ${isoWeek(this.monday)}`,
        sizers: ['Week 88'],
        description: `${formatDateLong(this.monday)} – ${formatDateLong(this.sunday)}`,
        before: navArrow(weekStepHash(this.monday, -1, this.today, range), 'Previous week', 'chevronLeft'),
        after: navArrow(weekStepHash(this.monday, 1, this.today, range), 'Next week', 'chevronRight'),
      },
      this.current ? this.missing : null,
      this.card,
      this.summary,
      this.grid.element,
      gridHint(),
    );
    this.update();
    if (this.current) this.ticker = window.setInterval(() => this.tick(), 1000);
  }

  destroy(): void {
    window.clearInterval(this.ticker);
    this.wide.removeEventListener('change', this.onWidth);
  }

  /** Every second: the live counter; a new date re-renders the view. */
  private tick(): void {
    const clock = this.app.clock();
    if (clock.today !== this.today) {
      this.update();
      return;
    }
    if (this.isCheckedIn()) {
      this.clockValue.textContent = formatClock(
        workedSeconds(this.app.profile, this.app.day(this.today), this.today, clock),
      );
    }
  }

  private isCheckedIn(): boolean {
    return this.app.day(this.today)?.intervals.some((interval) => interval.out === null) ?? false;
  }

  private toggle(): void {
    if (this.isCheckedIn()) {
      this.showErrors(this.app.checkOut());
      return;
    }
    const result = this.app.checkIn();
    if (result.ok) return;
    if (result.reason === 'missing-checkout') this.missing.querySelector('input')?.focus();
    else if (result.reason === 'invalid') this.showErrors(result.issues);
  }

  /** Errors of a refused check-in/out go to today's row; an unreadable file is a toast. */
  private showErrors(issues: Issue[]): void {
    const errors = issues.filter((issue) => issue.severity === 'error');
    const inRow = errors.filter((issue) => issue.code !== 'file-unreadable');
    for (const error of errors) if (!inRow.includes(error)) showToast({ tone: 'error', text: error.message });
    this.alert.textContent = inRow.map((issue) => issue.message).join(' ');
    if (inRow.length > 0) this.grid.showIssues(this.today, inRow);
  }

  update(): void {
    const clock = this.app.clock();
    if (this.current && weekStart(clock.today) !== this.monday) {
      // A new week began: the current week follows.
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      return;
    }
    this.today = clock.today;
    this.alert.textContent = '';
    this.grid.update();
    if (this.current) this.updateCard(clock);
    this.updateSummary(clock);
  }

  private updateCard(clock: Clock): void {
    const day = this.app.day(this.today);
    const open = day?.intervals.find((interval) => interval.out === null);
    const result = this.app.evaluate(this.today);
    replace(this.button, icon(open ? 'checkOut' : 'checkIn'), open ? 'Check out' : 'Check in');
    const seconds = workedSeconds(this.app.profile, day, this.today, clock);
    this.clockValue.textContent = result.running ? formatClock(seconds) : formatDuration(Math.ceil(seconds / 60));
    this.clockLabel.textContent = result.running ? 'running' : 'worked today';
    this.card.classList.toggle('running', result.running);
    const status = open ? `Checked in since ${formatHhMm(intervalMinutes(open, this.today).start)}` : 'Not checked in.';
    if (this.status.textContent !== status) this.status.textContent = status;
    const missing = this.app.openIntervals().find((entry) => entry.date < this.today);
    this.button.disabled = !open && missing !== undefined;
    if (missing) {
      this.renderMissing(missing.date);
    } else {
      delete this.missing.dataset.date;
      replace(this.missing);
    }
  }

  private updateSummary(clock: Clock): void {
    const week = totals(
      [...new Set([yearOf(this.monday), yearOf(this.sunday)])]
        .flatMap((year) => this.app.results(year))
        .filter((result) => result.date >= this.monday && result.date <= this.sunday),
    );
    const until = this.current ? this.today : this.sunday;
    const year = yearOf(until);
    const vacation = vacationYear(this.app.profile, this.app.results, year, clock);
    const balance = balanceUntil(this.app.profile, this.app.results, until);
    const today = this.app.evaluate(this.today);
    const rows: FigureRow[] = [
      ...(this.current
        ? [
            {
              label: 'Overtime today',
              value: formatDuration(today.overtime, true),
              ...(today.overtime < 0 ? { tone: 'negative' as const } : {}),
            },
          ]
        : []),
      {
        label: 'Overtime this week',
        value: formatDuration(week.overtime, true),
        ...(week.overtime < 0 ? { tone: 'negative' as const } : {}),
      },
      {
        label: this.current ? `Overtime balance ${year} (YTD)` : `Overtime balance ${year}`,
        value: formatDuration(balance, true),
        ...(this.current ? {} : { hint: `year to ${formatDateShort(until)}` }),
        ...(balance < 0 ? { tone: 'negative' as const } : {}),
      },
      vacation
        ? {
            label: `Vacation balance ${year}`,
            value: `${formatDays(vacation.balance)} days`,
            ...(vacation.balance < 0 ? { tone: 'warning' as const } : {}),
          }
        : { label: `Vacation balance ${year}`, value: '–', hint: 'no employment period' },
    ];
    replace(
      this.figures,
      rows.map((row) =>
        h(
          'div',
          { class: row.tone },
          h('dt', null, row.label, row.hint ? h('small', null, row.hint) : null),
          h('dd', null, row.value),
        ),
      ),
    );
    replace(
      this.summary,
      vacation && vacation.balance < 0 ? notice('warning', 'The vacation balance is negative.') : null,
    );
  }

  /** The notice asking for the missing check-out of a past day. */
  private renderMissing(date: string): void {
    if (this.missing.dataset.date === date) return;
    this.missing.dataset.date = date;
    const input = h('input', {
      type: 'text',
      size: 9,
      'aria-label': `Check-out time on ${formatDateLong(date)}`,
      placeholder: 'e.g. 1709',
    });
    const error = h('span', { class: 'status error', role: 'alert' });
    const save = (): void => {
      const parsed = parseTimeInput(input.value, { end: true });
      if (!parsed.ok || parsed.minutes === null) {
        error.textContent = parsed.ok ? 'Enter the check-out time.' : parsed.error;
        return;
      }
      const errors = this.app.setCheckOut(date, parsed.minutes).filter((issue) => issue.severity === 'error');
      error.textContent = errors.map((issue) => issue.message).join(' ');
      if (errors.length === 0) delete this.missing.dataset.date;
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') save();
    });
    replace(
      this.missing,
      notice(
        'warning',
        `Check-out missing on ${formatDateLong(date)}. The open check-in counts 0, and check-in is blocked until it is entered.`,
        h('label', null, 'Check-out time ', input),
        h('button', { type: 'button', onclick: save }, 'Save check-out'),
        ' ',
        error,
      ),
    );
  }
}
