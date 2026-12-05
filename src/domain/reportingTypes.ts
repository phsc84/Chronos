/** The fixed table of reporting types (§6.3). */
import type { ReportingTypeCode } from './model.ts';

export type Category = 'work' | 'dayOff' | 'vacation' | 'sickness' | 'education';

export interface ReportingType {
  code: ReportingTypeCode;
  label: string;
  category: Category;
  /** Whether check-in/out pairs are required, optional or not expected. */
  times: 'required' | 'optional' | 'none';
  /** Working time credited without check-in/out, as a share of the daily target. */
  credit: number;
  /** Vacation days booked on a full-length day. */
  vacationDays: number;
  help: string;
}

const WORK_HELP =
  'Includes any events within the scope of normal work activities, such as mandatory courses and town halls.';
const VACATION_HELP = 'Includes any personal absences that are covered by the company.';
const SICK_HELP = 'Also includes absences due to accidents.';
const EDUCATION_HELP = 'Includes contractually agreed education such as studies or school.';

export const REPORTING_TYPES: readonly ReportingType[] = [
  { code: 'w', label: 'Workday', category: 'work', times: 'required', credit: 0, vacationDays: 0, help: WORK_HELP },
  {
    code: 'c',
    label: 'Compensation (overtime reduction)',
    category: 'work',
    times: 'none',
    credit: 0,
    vacationDays: 0,
    help: 'A day off taken from the overtime balance.',
  },
  {
    code: 'p',
    label: 'Public holiday',
    category: 'dayOff',
    times: 'optional',
    credit: 0,
    vacationDays: 0,
    help: 'No target time on this day.',
  },
  {
    code: 'v',
    label: 'Vacation',
    category: 'vacation',
    times: 'none',
    credit: 1,
    vacationDays: 1,
    help: VACATION_HELP,
  },
  {
    code: 'vw',
    label: '½ Vacation + ½ Workday',
    category: 'vacation',
    times: 'required',
    credit: 0.5,
    vacationDays: 0.5,
    help: VACATION_HELP,
  },
  {
    code: 's',
    label: 'Sick leave (incl. accident)',
    category: 'sickness',
    times: 'none',
    credit: 1,
    vacationDays: 0,
    help: SICK_HELP,
  },
  {
    code: 'sw',
    label: '½ Sick leave + ½ Workday',
    category: 'sickness',
    times: 'required',
    credit: 0.5,
    vacationDays: 0,
    help: SICK_HELP,
  },
  {
    code: 'sv',
    label: '½ Sick leave + ½ Vacation',
    category: 'sickness',
    times: 'none',
    credit: 1,
    vacationDays: 0.5,
    help: SICK_HELP,
  },
  {
    code: 'e',
    label: 'Education',
    category: 'education',
    times: 'none',
    credit: 1,
    vacationDays: 0,
    help: EDUCATION_HELP,
  },
  {
    code: 'ew',
    label: '½ Education + ½ Workday',
    category: 'education',
    times: 'required',
    credit: 0.5,
    vacationDays: 0,
    help: EDUCATION_HELP,
  },
  {
    code: 'ev',
    label: '½ Education + ½ Vacation',
    category: 'education',
    times: 'none',
    credit: 1,
    vacationDays: 0.5,
    help: EDUCATION_HELP,
  },
];

const BY_CODE = new Map(REPORTING_TYPES.map((type) => [type.code, type]));

export function isReportingTypeCode(value: unknown): value is ReportingTypeCode {
  return typeof value === 'string' && BY_CODE.has(value as ReportingTypeCode);
}

export function reportingType(code: ReportingTypeCode): ReportingType {
  const type = BY_CODE.get(code);
  if (!type) throw new Error(`Unknown reporting type: ${code}`);
  return type;
}

/**
 * Filter of the code list (F2): codes containing the text, or if there are none,
 * reporting types with a label word starting with it.
 */
export function filterReportingTypes(text: string): ReportingType[] {
  const query = text.trim().toLowerCase();
  if (query === '') return [...REPORTING_TYPES];
  const byCode = REPORTING_TYPES.filter((type) => type.code.includes(query));
  if (byCode.length > 0) return byCode;
  return REPORTING_TYPES.filter((type) =>
    type.label
      .toLowerCase()
      .split(/[^a-z]+/)
      .some((word) => word.startsWith(query)),
  );
}

/** Credit > 0 or vacation days > 0 (`v vw s sw sv e ew ev`). */
export function isAbsence(code: ReportingTypeCode): boolean {
  const type = reportingType(code);
  return type.credit > 0 || type.vacationDays > 0;
}
