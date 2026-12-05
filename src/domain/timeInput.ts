/** Parsing of manual time input (F3, §16.3). */
import { MINUTES_PER_DAY } from './model.ts';

export type TimeInputResult = { ok: true; minutes: number | null } | { ok: false; error: string };

export interface TimeInputOptions {
  /** Allows 24:00 (check-out). */
  end?: boolean;
  /** The time used for `.` and `n`. */
  now?: Date;
}

const DIGITS = /^\d{1,4}$/;
const SEPARATED = /^(\d{1,2})[:.](\d{2})$/;

export function parseTimeInput(text: string, options: TimeInputOptions = {}): TimeInputResult {
  const input = text.trim().toLowerCase();
  if (input === '') return { ok: true, minutes: null };
  if (input === '.' || input === 'n') {
    const now = options.now ?? new Date();
    return { ok: true, minutes: now.getHours() * 60 + now.getMinutes() };
  }
  let hours: number;
  let minutes: number;
  const separated = SEPARATED.exec(input);
  if (separated) {
    hours = Number(separated[1]);
    minutes = Number(separated[2]);
  } else if (DIGITS.test(input)) {
    const value = Number(input);
    if (input.length <= 2) {
      hours = value;
      minutes = 0;
    } else {
      hours = Math.floor(value / 100);
      minutes = value % 100;
    }
  } else {
    return { ok: false, error: `“${text.trim()}” isn't a time. Use e.g. 715, 7:15 or 7.` };
  }
  if (minutes > 59) return { ok: false, error: `Minutes must be 00–59 (“${text.trim()}”).` };
  if (hours === 24 && minutes === 0) {
    return options.end
      ? { ok: true, minutes: MINUTES_PER_DAY }
      : { ok: false, error: '24:00 is only allowed as a check-out time.' };
  }
  if (hours > 23) return { ok: false, error: `Hours must be 0–23 (“${text.trim()}”).` };
  return { ok: true, minutes: hours * 60 + minutes };
}
