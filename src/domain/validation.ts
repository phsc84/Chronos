/** Schema and business validation (§10, §16.5). */
import {
  MAX_YEAR,
  MIN_YEAR,
  MINUTES_PER_DAY,
  NOTE_MAX_LENGTH,
  SCHEMA_VERSION,
  USER_ID_PATTERN,
  type Clock,
  type DayRecord,
  type Issue,
  type Profile,
  type ValidationOptions,
} from './model.ts';
import { evaluateDay, firstValidFrom, isEmployed, isWorkingDay } from './calculations.ts';
import { isEmptyDay } from './days.ts';
import { formatDateShort, WEEKDAYS } from './format.ts';
import { isAbsence, isReportingTypeCode, reportingType } from './reportingTypes.ts';
import { compareInstants, isDate, isInstant, isYear, minutesOnDay, parseHhMm, yearOf } from './time.ts';

export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** A finite number in steps of 0.5. */
function isHalfStep(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value * 2);
}

/** The problem of a `schemaVersion`, or `null` if it is supported. */
export function schemaVersionProblem(version: unknown): string | null {
  if (!Number.isInteger(version) || (version as number) < 1) return 'schemaVersion is missing or invalid';
  if ((version as number) > SCHEMA_VERSION) {
    return `schemaVersion ${String(version)} is newer than this version of Chronos supports (${SCHEMA_VERSION}). Update Chronos.`;
  }
  return null;
}

/** All problems of a profile; empty if it is valid. */
export function validateProfile(value: unknown): string[] {
  if (!isObject(value)) return ['the profile must be a JSON object'];
  const problems: string[] = [];
  const version = schemaVersionProblem(value.schemaVersion);
  if (version) return [version];
  if (typeof value.userId !== 'string' || !USER_ID_PATTERN.test(value.userId)) {
    problems.push('userId must match [a-z0-9_-]{2,48}');
  }
  if (typeof value.displayName !== 'string') problems.push('displayName must be a string');
  if (!isDate(value.birthDate)) problems.push('birthDate must be a date (YYYY-MM-DD)');

  if (!Array.isArray(value.schedule) || value.schedule.length === 0) {
    problems.push('schedule needs at least one entry');
  } else {
    const seen = new Set<string>();
    value.schedule.forEach((entry: unknown, index) => {
      if (!isObject(entry) || !isDate(entry.validFrom)) {
        problems.push(`schedule[${index}].validFrom must be a date`);
        return;
      }
      if (seen.has(entry.validFrom)) problems.push(`schedule: ${entry.validFrom} is listed twice`);
      seen.add(entry.validFrom);
      if (!Array.isArray(entry.days) || entry.days.length !== 7) {
        problems.push(`schedule[${index}].days needs seven entries, Monday first`);
      } else {
        entry.days.forEach((day: unknown, dayIndex) => {
          const minutes = typeof day === 'string' ? parseHhMm(day) : null;
          if (day !== null && (minutes === null || minutes <= 0 || minutes > MINUTES_PER_DAY)) {
            problems.push(`schedule[${index}]: ${WEEKDAYS[dayIndex] ?? ''} must be HH:MM (up to 24:00) or empty`);
          }
        });
        if (entry.days.every((day: unknown) => day === null)) {
          problems.push(`schedule[${index}] needs at least one working day`);
        }
      }
      if (!isFiniteNumber(entry.percentage) || entry.percentage <= 0 || entry.percentage > 100) {
        problems.push(`schedule[${index}].percentage must be 1–100`);
      }
    });
  }

  if (!Array.isArray(value.vacationEntitlement) || value.vacationEntitlement.length === 0) {
    problems.push('vacationEntitlement needs at least one entry');
  } else {
    value.vacationEntitlement.forEach((bracket: unknown, index) => {
      if (
        !isObject(bracket) ||
        !Number.isInteger(bracket.fromAge) ||
        (bracket.fromAge as number) < 0 ||
        !isHalfStep(bracket.days) ||
        bracket.days < 0
      ) {
        problems.push(`vacationEntitlement[${index}] needs fromAge (whole number) and days (steps of 0.5)`);
      }
    });
    if (!value.vacationEntitlement.some((bracket: unknown) => isObject(bracket) && bracket.fromAge === 0)) {
      problems.push('vacationEntitlement needs an entry with fromAge 0');
    }
  }

  if (value.additionalVacation !== undefined) {
    if (!Array.isArray(value.additionalVacation)) {
      problems.push('additionalVacation must be a list');
    } else {
      value.additionalVacation.forEach((entry: unknown, index) => {
        if (!isObject(entry) || !isYear(entry.year) || !isHalfStep(entry.days)) {
          problems.push(`additionalVacation[${index}] needs year (${MIN_YEAR}–${MAX_YEAR}) and days (steps of 0.5)`);
        } else if (entry.remark !== undefined && typeof entry.remark !== 'string') {
          problems.push(`additionalVacation[${index}].remark must be a string`);
        }
      });
    }
  }

  if (!Array.isArray(value.years)) {
    problems.push('years must be a list');
  } else {
    const seen = new Set<number>();
    let firstStart: string | undefined;
    value.years.forEach((entry: unknown, index) => {
      if (!isObject(entry) || !isYear(entry.year) || !isDate(entry.employmentStart) || !isDate(entry.employmentEnd)) {
        problems.push(`years[${index}] needs year (${MIN_YEAR}–${MAX_YEAR}), employmentStart and employmentEnd`);
        return;
      }
      const year = entry.year;
      if (seen.has(year)) problems.push(`years: ${year} is listed twice`);
      seen.add(year);
      if (yearOf(entry.employmentStart) !== year || yearOf(entry.employmentEnd) !== year) {
        problems.push(`years[${index}]: the employment period must lie in ${year}`);
      } else if (entry.employmentStart > entry.employmentEnd) {
        problems.push(`years[${index}]: employmentStart is after employmentEnd`);
      }
      if (!firstStart || entry.employmentStart < firstStart) firstStart = entry.employmentStart;
    });
    const firstFrom = Array.isArray(value.schedule)
      ? value.schedule
          .flatMap((entry: unknown) => (isObject(entry) && isDate(entry.validFrom) ? [entry.validFrom] : []))
          .sort()[0]
      : undefined;
    if (firstStart && firstFrom && firstFrom > firstStart) {
      problems.push(
        `schedule: the first working hours must be valid from ${firstStart} (start of the employment in ${yearOf(firstStart)}) or earlier`,
      );
    }
  }

  if (value.openingBalance !== undefined) {
    const opening = value.openingBalance;
    if (
      !isObject(opening) ||
      !isDate(opening.asOf) ||
      typeof opening.overtime !== 'string' ||
      parseHhMm(opening.overtime) === null ||
      !isHalfStep(opening.vacationDays)
    ) {
      problems.push('openingBalance needs asOf (date), overtime (HH:MM) and vacationDays (steps of 0.5)');
    }
  }

  if (!isInstant(value.updatedAt)) problems.push('updatedAt must be an ISO 8601 timestamp');
  return problems;
}

/** Problems of the header line of a year file. */
export function headerProblems(value: unknown): string[] {
  if (!isObject(value) || value.type !== 'header') {
    return ['the first line must be the header ({"type":"header",…})'];
  }
  const version = schemaVersionProblem(value.schemaVersion);
  if (version) return [version];
  const problems: string[] = [];
  if (typeof value.userId !== 'string' || !USER_ID_PATTERN.test(value.userId)) {
    problems.push('header userId is invalid');
  }
  if (!isYear(value.year)) problems.push('header year is invalid');
  return problems;
}

/** Structural problems of a day record in a year file. */
export function dayRecordProblems(value: unknown, year: number): string[] {
  if (!isObject(value) || value.type !== 'day') return ['expected a day record ({"type":"day",…})'];
  const problems: string[] = [];
  if (!isDate(value.date)) problems.push('date must be YYYY-MM-DD');
  else if (yearOf(value.date) !== year) problems.push(`date ${value.date} isn't in ${year}`);
  if (value.code !== null && !isReportingTypeCode(value.code)) {
    problems.push(`unknown code ${JSON.stringify(value.code)}`);
  }
  if (!Array.isArray(value.intervals)) {
    problems.push('intervals must be a list');
  } else {
    value.intervals.forEach((interval: unknown, index) => {
      if (!isObject(interval) || !isInstant(interval.in) || !(interval.out === null || isInstant(interval.out))) {
        problems.push(`intervals[${index}] needs in (timestamp) and out (timestamp or null)`);
      }
    });
  }
  if (value.note !== undefined && typeof value.note !== 'string') problems.push('note must be a string');
  if (!isInstant(value.updatedAt)) problems.push('updatedAt must be an ISO 8601 timestamp');
  return problems;
}

/** The warnings and errors of a day (§16.5, in this order). */
export function dayIssues(
  profile: Profile,
  day: DayRecord,
  clock: Clock,
  options: ValidationOptions,
  worked: number = evaluateDay(profile, day, day.date, clock).worked,
): Issue[] {
  const issues: Issue[] = [];
  const { date } = day;
  if (!isEmployed(profile, date) && !isEmptyDay(day)) {
    issues.push({
      severity: 'error',
      code: 'outside-employment',
      field: 'date',
      message: 'The date is outside the employment period, so it doesn’t count.',
    });
  }
  const first = firstValidFrom(profile);
  if (first && date < first && !isEmptyDay(day)) {
    issues.push({
      severity: 'error',
      code: 'no-target',
      field: 'date',
      message: `There are no working hours before ${formatDateShort(first)}. Add them in Profile.`,
    });
  }

  let open = 0;
  day.intervals.forEach((interval, index) => {
    const start = minutesOnDay(interval.in, date);
    if (!(start >= 0 && start < MINUTES_PER_DAY)) {
      issues.push({
        severity: 'error',
        code: 'outside-day',
        field: 'in',
        interval: index,
        message: 'Check-in must lie on this day.',
      });
    }
    if (interval.out === null) {
      open += 1;
      return;
    }
    const end = minutesOnDay(interval.out, date);
    if (!(end > 0 && end <= MINUTES_PER_DAY)) {
      issues.push({
        severity: 'error',
        code: 'outside-day',
        field: 'out',
        interval: index,
        message: 'Check-out must lie on this day (24:00 at the latest).',
      });
    } else if (compareInstants(interval.out, interval.in) <= 0) {
      issues.push({
        severity: 'error',
        code: 'out-before-in',
        field: 'out',
        interval: index,
        message: 'Check-out must be after check-in.',
      });
    }
  });

  for (let index = 1; index < day.intervals.length; index += 1) {
    const previous = day.intervals[index - 1];
    const current = day.intervals[index];
    if (!previous || !current) continue;
    if (compareInstants(current.in, previous.in) < 0) {
      issues.push({
        severity: 'error',
        code: 'unsorted',
        field: 'in',
        interval: index,
        message: 'Intervals must be sorted by check-in.',
      });
    } else if (previous.out === null || compareInstants(current.in, previous.out) < 0) {
      issues.push({ severity: 'error', code: 'overlap', field: 'in', interval: index, message: 'Intervals overlap.' });
    }
  }

  if (open > 1) {
    issues.push({
      severity: 'error',
      code: 'several-open',
      message: 'Only one interval can be open (without check-out).',
    });
  } else if (open === 1 && date < clock.today) {
    issues.push({
      severity: 'warning',
      code: 'missing-checkout',
      field: 'out',
      message: 'Check-out missing. The open check-in counts 0 until it is entered.',
    });
  }

  if (day.code) {
    const type = reportingType(day.code);
    if (type.times === 'required' && day.intervals.length === 0) {
      issues.push({
        severity: 'warning',
        code: 'times-missing',
        field: 'code',
        message: day.code === 'w' ? 'Workday without times.' : `“${day.code}” needs check-in/out times.`,
      });
    }
    if (type.times === 'none' && day.intervals.length > 0) {
      issues.push({
        severity: 'warning',
        code: 'times-unexpected',
        field: 'code',
        message: `“${day.code}” doesn't expect times; they still count.`,
      });
    }
    if (isAbsence(day.code) && !isWorkingDay(profile, date) && !issues.some((issue) => issue.code === 'no-target')) {
      issues.push({
        severity: 'warning',
        code: 'absence-day-off',
        field: 'code',
        message: 'Absence on a non-working day: no credit and no vacation booked.',
      });
    }
  } else if (day.intervals.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'no-code',
      field: 'code',
      message: 'Times without a reporting type don’t count. Choose a code.',
    });
  }

  if (worked > options.dailyWarningHours * 60) {
    issues.push({
      severity: 'warning',
      code: 'long-day',
      message: `More than ${options.dailyWarningHours} hours worked.`,
    });
  }

  const note = day.note ?? '';
  if (note.length > NOTE_MAX_LENGTH) {
    issues.push({
      severity: 'error',
      code: 'note-length',
      field: 'note',
      message: `The note is longer than ${NOTE_MAX_LENGTH} characters.`,
    });
  }
  if (/[\r\n]/.test(note)) {
    issues.push({ severity: 'error', code: 'note-lines', field: 'note', message: 'The note must be a single line.' });
  }
  return issues;
}
