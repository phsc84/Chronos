/** Data model of the Chronos files (§6) and the shared constants (§16.2). */

export const SCHEMA_VERSION = 1;
export const USER_ID_MAX = 48;
export const USER_ID_PATTERN = new RegExp(`^[a-z0-9_-]{2,${USER_ID_MAX}}$`);
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2999;
export const MINUTES_PER_DAY = 1440;
export const NOTE_MAX_LENGTH = 500;
export const MAX_FILE_SIZE = 10 * 1024 * 1024;
export const UNDO_LIMIT = 100;

export type ReportingTypeCode = 'w' | 'c' | 'p' | 'v' | 'vw' | 's' | 'sw' | 'sv' | 'e' | 'ew' | 'ev';

export interface Interval {
  in: string;
  out: string | null;
}

export interface DayRecord {
  type: 'day';
  date: string;
  code: ReportingTypeCode | null;
  intervals: Interval[];
  /** May be missing in files; Chronos always writes it. */
  note?: string;
  updatedAt: string;
}

export interface YearHeader {
  type: 'header';
  schemaVersion: number;
  userId: string;
  year: number;
}

export interface YearFile {
  header: YearHeader;
  days: DayRecord[];
}

export interface WorkSchedule {
  validFrom: string;
  /** Daily target `HH:MM` for Monday to Sunday, `null` on a day off. */
  days: (string | null)[];
  percentage: number;
}

export interface VacationBracket {
  fromAge: number;
  days: number;
}

export interface AdditionalVacation {
  year: number;
  days: number;
  remark?: string;
}

export interface EmploymentYear {
  year: number;
  employmentStart: string;
  employmentEnd: string;
}

export interface OpeningBalance {
  asOf: string;
  overtime: string;
  vacationDays: number;
}

export interface Profile {
  schemaVersion: number;
  userId: string;
  displayName: string;
  birthDate: string;
  schedule: WorkSchedule[];
  vacationEntitlement: VacationBracket[];
  additionalVacation?: AdditionalVacation[];
  years: EmploymentYear[];
  openingBalance?: OpeningBalance;
  updatedAt: string;
}

/** The time a calculation runs at, passed in so the domain stays pure. */
export interface Clock {
  /** Local date `YYYY-MM-DD`. */
  today: string;
  /** Epoch milliseconds. */
  now: number;
}

export interface DayResult {
  date: string;
  code: ReportingTypeCode | null;
  /** Employed, a working day and not a public holiday. */
  targetDay: boolean;
  workingDay: boolean;
  employed: boolean;
  target: number;
  worked: number;
  overtime: number;
  vacationDays: number;
  missingCheckout: boolean;
  running: boolean;
}

export interface VacationYear {
  year: number;
  entitlement: number;
  carryover: number;
  booked: number;
  taken: number;
  planned: number;
  balance: number;
}

export type IssueField = 'code' | 'in' | 'out' | 'note' | 'date';

export interface Issue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  interval?: number;
  field?: IssueField;
}

/** Options of the validation that come from the local settings. */
export interface ValidationOptions {
  dailyWarningHours: number;
}

/** Results of one year, by year; created per change and day by the application. */
export type YearResults = (year: number) => DayResult[];

/** Looks up the record of a date. */
export type DayLookup = (date: string) => DayRecord | undefined;
