# Chronos – Specification

| | |
|---|---|
| **Document** | Chronos working-time logger – technical and functional specification |
| **Version** | 1.0 |
| **Date** | 2026-11-26 |
| **Status** | Implemented (v1). Open point: the manual checks in §14.3. |
| **Replaces** | Excel workbook *Time Logger v2.5* (migrated with the separate tool *chronos-migrator*, F10) |

Sections 1–15 define the requirements. Sections 16 and 17 are the reconstruction reference: together with them, the specification describes the built `chronos.html` completely enough to rebuild it (logic, files, texts, layout and styles).

### Change log

| Version | Change |
|---|---|
| 1.0 | Initial version |

---

## 1. Purpose

Chronos replaces the Excel workbook *Time Logger v2.5*, which records daily **working time** (check-in/check-out), **absences** (vacation, sickness, education, public holidays) and calculates **overtime** and the **vacation balance**.

Chronos has to:

- reproduce the calculations of the Excel workbook (§7), with the deviations listed in §7.7,
- make **manual time entry** at least as fast as in Excel, and add one-click check-in/out,
- run **fully offline**, without a server, an installation or a database,
- store all data in **plain text files** that can be exchanged by email,
- run on a **managed corporate workstation** where unsigned executables may be blocked.

Chronos is built as a **single static HTML file** with TypeScript compiled to JavaScript, running in Microsoft Edge (Chromium). It reads and writes a local data folder through the File System Access API.

## 2. Scope

### 2.1 In scope (v1)

- Manual entry of check-in/check-out times per day (any number of pairs)
- One-click check-in/check-out with the current time
- Reporting type per day (workday, compensation, public holiday, vacation, sickness, education and their half-day combinations)
- Assigning a reporting type to a date range (e.g. a vacation week)
- Calculation of worked time, target time and overtime per day, month and year
- Vacation entitlement (age brackets, pro rata, additional days), carryover, booked days and balance
- Personal master data: name, birth date, target working hours history, vacation rules, employment period per year
- Week (*Report times*), year (with expandable months) and multi-year overview views
- CSV export for Excel
- Import and merge of data files (e.g. from a second machine)
- Loading the files made by the separate tool *chronos-migrator* from a *Time Logger v2.5* workbook (F10)
- Offline operation without any network access

### 2.2 Out of scope (v1)

- Project or activity tracking (not part of the Excel workbook; decided in Q1)
- Carrying the overtime balance over into the next year (decided in Q3)
- Automatic public holiday calendars. Public holidays are entered manually, as in Excel (see Q4)
- Server, cloud sync, user accounts, authentication, approval workflows
- Database (local or remote)
- Firefox and Safari (they don't support the required API)
- Background tracking while the browser tab is closed, tray icon, global hotkeys
- Encryption of data files

## 3. Constraints and assumptions

| ID | Constraint / assumption |
|---|---|
| C1 | Target runtime is the current stable **Microsoft Edge** on Windows 10/11. Chrome is supported as a secondary target. |
| C2 | The app is opened from a local or network path (`file://`). No web server is used. |
| C3 | The app makes **no network requests**: no CDN, no fonts or analytics loaded from the internet. |
| C4 | The data files are the **single source of truth**. Browser storage (IndexedDB) holds only local settings and the folder handle. |
| C5 | Data must be readable and editable with a text editor and exchangeable by email (optionally zipped). |
| C6 | Data volume is small: one record per user and day, at most 366 records per user and year. |
| C7 | Chronos is a **personal** tool: each user maintains their own data. Exchange serves backups, a second machine, or passing data on. |
| C8 | **Verified (M0, 2026-11-20, Edge 157, `file://`):** the File System Access API works on the target workstation. Selecting a folder, writing, reading back (UTF-8), overwriting, creating subfolders and JSONL files, listing, and reconnecting after a browser restart all passed. |
| C9 | Approval by IT security is not required for this application (decided by the owner, Q8). |
| C10 | The app folder is typically located in **OneDrive** (tested in M0). See §5.1. |

## 4. Architecture

### 4.1 Overview

```text
chronos.html  (single file: HTML + inlined JS + CSS)
 ├─ UI layer           views, day grid, forms, dialogs (DOM)
 ├─ Application layer  use cases: check in/out, edit day, set range, import, export
 ├─ Domain layer       model, reporting types, time input parsing, calculations, vacation, merge  ← pure TS, no DOM
 └─ Storage layer      FsAccessStore | FallbackStore                                               ← one interface
                        └─ Data folder (<userId>/profile.json, <userId>/<year>.jsonl)
```

Rules:

- The **domain layer** has no dependencies on the DOM or browser APIs, so it can be unit-tested in Node.
- Data files are read and written only through the `DataStore` interface (§8.1). Only the setup (§8.2: folder selection, data root, loading files in fallback mode) and the fallback notice (*Download changed files*, §8.3) use the store implementations directly; the local settings (§8.4) are read and written by the UI.
- All changes of the data go through the application layer, which validates, persists and then updates the UI. A settings change is recorded there for undo (F2) and then stored by the UI.
- All calculations (§7) are implemented **once** in the domain layer. Views never calculate on their own.

### 4.2 Technology stack

| Area | Choice |
|---|---|
| Language | TypeScript (`strict: true`, plus `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitReturns`); browser code is checked without Node types |
| Build | Vite with `vite-plugin-singlefile`, producing one `dist/chronos.html`; build target Edge/Chrome 129 (the CSS uses anchor positioning). The CSP (§11) is added by the build only, not by the development server. |
| UI | Plain DOM with TypeScript, no framework (decided, Q7). Text is always inserted as text nodes. |
| Styling | Plain CSS with own design tokens (navy top bar, navigation rail, callouts, dialogs); system font stack (`Segoe UI`), no web fonts (the CSP allows none). App icon `assets/chronos-icon.svg`, embedded once as the favicon. |
| Tests | Vitest for the domain, storage, application and export logic; Playwright GUI tests against the built `dist/chronos.html` in the installed Edge |
| Linting | ESLint with the type-checked rules of `typescript-eslint`, exhaustive `switch`, `eqeqeq` (smart), and no HTML strings (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`) |
| Runtime dependencies | **None.** Every dependency would have to work offline and be inlined. |

The development environment needs Node.js 22.12 or later (LTS) and npm. If the public npm registry is blocked by the corporate network, use the internal package mirror (if available) or build on a machine with access. The built HTML file itself needs no internet.

### 4.3 Project structure

```text
chronos/
├─ index.html
├─ vite.config.ts             # single-file build, CSP and favicon injection
├─ playwright.config.ts       # GUI tests (installed Edge, Europe/Zurich)
├─ eslint.config.js
├─ tsconfig.json              # src/tsconfig.json: browser code without Node types
├─ package.json
├─ assets/chronos-icon.svg
├─ src/
│  ├─ main.ts                 # starts ui/setup.ts
│  ├─ env.d.ts                # build-time constant: app version
│  ├─ domain/
│  │  ├─ model.ts             # types: Profile, DayRecord, Interval, ReportingTypeCode
│  │  ├─ reportingTypes.ts    # fixed table of reporting types and their semantics (§6.3), code filter
│  │  ├─ timeInput.ts         # parsing of manual time input (F3)
│  │  ├─ time.ts              # ISO 8601 with offset, local dates, durations
│  │  ├─ days.ts              # day records, intervals, default profile
│  │  ├─ calculations.ts      # worked / target / overtime (§7.1–7.4)
│  │  ├─ vacation.ts          # entitlement, carryover, balance (§7.5)
│  │  ├─ validation.ts        # schema and business validation (§10)
│  │  ├─ merge.ts             # merge rules (F11)
│  │  └─ format.ts            # display formats (F8)
│  ├─ storage/
│  │  ├─ DataStore.ts         # interface + TextStore: parsing, writing, unreadable files (both modes)
│  │  ├─ fsAccessStore.ts     # incl. data root resolution (§5)
│  │  ├─ fs-access.d.ts       # types of the File System Access API not in the DOM library
│  │  ├─ fallbackStore.ts
│  │  ├─ serialization.ts
│  │  └─ settings.ts          # IndexedDB: local settings + directory handle
│  ├─ app/
│  │  ├─ useCases.ts          # ChronosApp: all state changes
│  │  └─ importPlan.ts        # import validation and merge without writing (F11)
│  ├─ export/csv.ts
│  └─ ui/
│     ├─ setup.ts             # first start, data folder, user, profile creation (F1, §8.2, §8.3)
│     ├─ shell.ts             # top bar, navigation rail, notices, routing
│     ├─ routes.ts            # view addresses and navigation limits (F6)
│     ├─ dom.ts, icons.ts
│     ├─ views/               # View (interface), ReportView, YearView, OverviewView, ProfileView, SettingsView
│     ├─ components/          # BalanceChart, CodeSelect, DayGrid, Form, ImportPanel,
│     │                        # Notice, PageHead, PeriodMenu, RangeDialog, Table, Topbar
│     └─ styles.css
└─ tests/
   ├─ helpers.ts              # reference profile, day builder, fixed clock
   ├─ timeInput.test.ts
   ├─ calculations.test.ts    # incl. the reference cases in §14
   ├─ vacation.test.ts
   ├─ validation.test.ts
   ├─ merge.test.ts
   ├─ serialization.test.ts
   ├─ fsAccessStore.test.ts
   ├─ settings.test.ts        # validation of stored local settings
   ├─ useCases.test.ts
   ├─ routes.test.ts
   ├─ csv.test.ts
   └─ gui/                    # Playwright: setup, later start, day grid, navigation, report, profile, exchange;
                              # fixtures.ts: fake data folder, error, CSP and network checks
```

## 5. Data folder layout

The app file and the data live in the same folder, but the data is kept in its own subfolder `chronos-data/`. Each user has a subfolder named after their `userId`.

```text
Chronos/                        # app folder, selected by the user once
├─ chronos.html                 # the app; can be replaced by a newer version without touching data
└─ chronos-data/                # data root, created by Chronos
   ├─ chronos.json              # marker file (see below)
   └─ peter-parker/             # userId
      ├─ profile.json           # personal master data (§6.2)
      ├─ 2025.jsonl             # day records 2025 (§6.4)
      └─ 2026.jsonl             # day records 2026
```

**Resolving the data root.** A page opened from `file://` can't access its own folder; the user selects the folder of `chronos.html` once (§8.2). Only a folder containing a `chronos*.html` file (also `.htm`, in any letter case) is accepted, so the data always lies next to the app. Chronos then resolves the data root as follows:

1. The selected folder contains a subfolder `chronos-data/` with `chronos.json` → that subfolder is the data root.
2. Otherwise Chronos creates the subfolder and the marker file right away; the folder was checked to contain `chronos.html`, so no confirmation is asked.

A `chronos-data/` subfolder **without** a marker file is not used automatically; Chronos shows a message instead, so it never writes into an unrelated folder of the same name. Only a folder left over from a failed creation (nothing in it but an empty `chronos.json` and the browser's `.crswap` files, or nothing at all) is reused. If the creation fails, the message names the folder and the browser's reason.

**Marker file `chronos.json`:**

```json
{ "type": "chronos-data", "schemaVersion": 1, "createdAt": "2026-11-20T08:45:00+01:00" }
```

Its `schemaVersion` is the version of the folder layout. A higher version than the app supports is rejected (R1), and so is a `chronos.json` whose `type` isn't `chronos-data`.

Advantages of this layout:
- The app can be updated by replacing `chronos.html` without any risk to the data.
- Everything to send or back up is in one folder: `chronos-data/<userId>/`.
- Other files in the app folder (notes, the old Excel workbook) are never touched.

- `userId`: lowercase `[a-z0-9_-]{2,48}`, a technical ID derived from the name on first start (F1); never entered or changed by the user. Only subfolders matching this pattern are listed as users.
- Day records are stored **one file per user and year**, like the year sheets in Excel.
- To pass on data, the user sends the files of their folder, or the whole folder zipped.
- Encoding: **UTF-8 without BOM**, line endings **LF**. On read, also accept CRLF and a BOM.
- Chronos only reads files that match the expected names (`profile.json`, `YYYY.jsonl`, and the OneDrive conflict copies of §5.1). Other files in the folders are ignored, also when files are loaded in fallback mode (§8.3). Every file is read up to the size limit of §11.

### 5.1 OneDrive

The data folder is expected to be in OneDrive. Chronos doesn't use the OneDrive API; OneDrive simply syncs the files. Consequences:

| Topic | Behaviour in Chronos |
|---|---|
| **Sync conflicts** (same file changed on two machines before syncing) | OneDrive keeps both versions and renames one, e.g. `2026-<COMPUTERNAME>.jsonl`. On start, Chronos looks for files matching `YYYY-*.jsonl` or `profile-*.json` in the user folder and shows *"OneDrive conflict copy found"* with a preview of the merge as in an import (F11, including the differences of a profile) and **Merge and delete**, which merges it with the import rules and deletes it once the merged days are written. |
| **Files On-Demand** (file only in the cloud) | Reading a cloud-only file triggers a download. Without a connection, reading fails; Chronos shows *"File not available offline"* with the file name and doesn't write. The same message appears for any read error other than a missing permission. Recommendation in the message and the help: set the Chronos folder to *Always keep on this device*. |
| **Backup** | OneDrive version history serves as the backup. Chronos doesn't create its own backup copies. |
| **Two machines** | Supported via OneDrive sync. Use Chronos on one machine at a time; otherwise conflict copies occur (see above). |
| **Changes made elsewhere** (a second window, or a window left open while working on another machine) | Before writing a file, Chronos compares it with the content it last read or wrote. If it was changed elsewhere, Chronos merges it with the import rules (F11) instead of overwriting it, and says so. Changed files are also taken over when the window gets the focus or becomes visible again, and every minute while it is visible. For the profile, the whole profile with the later `updatedAt` wins; if the open window's profile wins, it is written without a message. Taking over changes clears the undo history (F2). |

## 6. Data model

### 6.1 Common rules

| Rule | Description |
|---|---|
| R1 | Every file carries `schemaVersion` (currently `1`). Files with a higher version than the app supports are rejected and never overwritten. |
| R2 | Every day record and the profile have `updatedAt`, set to the current time on every change. |
| R3 | Timestamps are **ISO 8601 with offset**, second precision, e.g. `2026-11-20T07:15:00+01:00`. UTC (`Z`) is accepted on read. Calendar dates are `YYYY-MM-DD`. Years always have four digits (1900–2999), in files, in the profile and in every input: date fields are limited to that range, year fields take four digits. |
| R4 | Unknown properties are **preserved** on read and write (forward compatibility). |
| R5 | A day is identified by `userId` and `date` (natural key). There is at most one record per user and date. |
| R6 | Clearing a day doesn't remove the record. It keeps an empty record (`code: null`, no intervals) with a new `updatedAt`, so the clearing propagates through imports. |

### 6.2 `profile.json`

Equivalent of the Excel sheet *Basic Data*, plus the start and end dates of each year sheet.

```json
{
  "schemaVersion": 1,
  "userId": "peter-parker",
  "displayName": "Peter Parker",
  "birthDate": "1980-01-01",
  "schedule": [
    { "validFrom": "2026-01-01", "days": ["08:24", "08:24", "08:24", "08:24", "08:24", null, null], "percentage": 100 },
    { "validFrom": "2026-08-01", "days": ["08:24", "08:24", "04:12", null, null, null, null], "percentage": 50 }
  ],
  "vacationEntitlement": [
    { "fromAge": 0,  "days": 25 },
    { "fromAge": 40, "days": 28 },
    { "fromAge": 50, "days": 30 }
  ],
  "additionalVacation": [
    { "year": 2026, "days": 1, "remark": "Service anniversary" }
  ],
  "years": [
    { "year": 2026, "employmentStart": "2026-01-01", "employmentEnd": "2026-12-31" }
  ],
  "openingBalance": { "asOf": "2026-01-01", "overtime": "00:00", "vacationDays": 0 },
  "updatedAt": "2026-11-20T08:00:00+01:00"
}
```

| Field | Rules |
|---|---|
| `schedule` | The working hours (F7). At least one entry, each `validFrom` only once; the entry with the latest `validFrom` ≤ date applies. `days` holds the daily target `HH:MM` for Monday to Sunday (seven values, `null` on a day off, at least one working day, at most 24:00). `percentage` (above 0, at most 100) is the employment level: it scales the vacation entitlement and sets the length of a vacation day (§7.5). The first `validFrom` must not be later than the first `employmentStart` in `years`; days before it can't be reported (§10). |
| `vacationEntitlement` | At least one entry, one with `fromAge: 0`. `fromAge` is a whole number ≥ 0, `days` ≥ 0 in steps of 0.5. The days are for full time (100 %); the entry with the highest `fromAge` ≤ age applies (§7.5). |
| `additionalVacation` | Optional, may contain several entries per year. `days` may be fractional in steps of 0.5 and negative (a correction). |
| `years` | One entry per tracked year, each year only once; the list may be empty. `employmentStart` and `employmentEnd` lie in that year, the start not after the end. For a mid-year entry or exit, these are the first and last workdays (as in Excel cells A1/A2). |
| `openingBalance` | Optional. Overtime and vacation balance from before Chronos (e.g. from paper records). `overtime` is `HH:MM`, negative with a leading minus (e.g. `-01:15`), and is added to the year that contains `asOf` only; `vacationDays` (steps of 0.5, may be negative) becomes the carryover of the first year in `years` from `asOf` on (earlier years don't carry into it). *chronos-migrator* takes it from the carryover of the first year in the Excel sheet *Overview* (F10, §7.7). |

### 6.3 Reporting types

The reporting types are **fixed in the code** (`reportingTypes.ts`), because the calculations depend on them. Their labels may be translated later.

| Code | Label | Category | Times | Credit (share of daily target) | Vacation days |
|---|---|---|---|---|---|
| `w` | Workday | work | required | 0 | 0 |
| `c` | Compensation (overtime reduction) | work | none | 0 | 0 |
| `p` | Public holiday | day off | optional | 0 (day off, target 0) | 0 |
| `v` | Vacation | vacation | none | 1 | 1 |
| `vw` | ½ Vacation + ½ Workday | vacation | required | ½ | 0.5 |
| `s` | Sick leave (incl. accident) | sickness | none | 1 | 0 |
| `sw` | ½ Sick leave + ½ Workday | sickness | required | ½ | 0 |
| `sv` | ½ Sick leave + ½ Vacation | sickness | none | 1 | 0.5 |
| `e` | Education | education | none | 1 | 0 |
| `ew` | ½ Education + ½ Workday | education | required | ½ | 0 |
| `ev` | ½ Education + ½ Vacation | education | none | 1 | 0.5 |

Definitions:

- **Times** says whether check-in/out pairs are required, optional or not expected for this type.
- **Credit** is working time credited without check-in/out, as a share of the day's target.
- **Vacation days** is the number of vacation days booked by this type on a full-length day; a shorter day books its share (§7.5).
- The categories determine the colour coding in the views (as in the Excel conditional formatting): work, day off, vacation, sickness and education.

Explanatory texts from the Excel sheet *Reporting Types*, shown as help in the code selector:

- *Workday*: includes any events within the scope of normal work activities, such as mandatory courses and town halls.
- *Vacation*: includes any personal absences that are covered by the company.
- *Sick leave*: also includes absences due to accidents.
- *Education*: includes contractually agreed education such as studies or school.

*Compensation* (“A day off taken from the overtime balance.”) and *Public holiday* (“No target time on this day.”) have their own help; the half-day codes show the help of their first part. The legend names `s` *Sick leave*.

### 6.4 Day records (`<userId>/<year>.jsonl`)

One JSON object per line, sorted by `date`. The **first line is a header**.

```jsonl
{"type":"header","schemaVersion":1,"userId":"peter-parker","year":2026}
{"type":"day","date":"2026-11-19","code":"w","intervals":[{"in":"2026-11-19T07:15:00+01:00","out":"2026-11-19T12:00:00+01:00"},{"in":"2026-11-19T12:45:00+01:00","out":"2026-11-19T17:09:00+01:00"}],"note":"","updatedAt":"2026-11-19T17:09:30+01:00"}
{"type":"day","date":"2026-11-20","code":"w","intervals":[{"in":"2026-11-20T07:12:00+01:00","out":null}],"note":"","updatedAt":"2026-11-20T07:12:05+01:00"}
{"type":"day","date":"2026-11-23","code":"v","intervals":[],"note":"","updatedAt":"2026-11-18T10:00:00+01:00"}
```

| Field | Type | Required | Rules |
|---|---|---|---|
| `type` | `"day"` | yes | |
| `date` | `YYYY-MM-DD` | yes | within the file's year; outside the employment period only as allowed in §10 |
| `code` | string or `null` | yes | code from §6.3, or `null` for an empty day |
| `intervals` | array | yes | check-in/out pairs, sorted by `in`, not overlapping (§10) |
| `intervals[].in` | ISO 8601 | yes | on the local `date` |
| `intervals[].out` | ISO 8601 or `null` | yes | `null` = currently checked in. Otherwise `out > in`, at the latest 24:00 of the same day. |
| `note` | string | no | max. 500 characters, single line |
| `updatedAt` | ISO 8601 | yes | R2 |

- Excel allows four pairs per day. Chronos allows any number; the grid shows two pairs and expands when needed.
- The rules of this table are checked when a day is saved and when files are imported (§10, F11). Reading the data folder checks only the structure (types, dates in the file's year, timestamps), so a file edited by hand stays readable.
- Times are stored with **minute precision** (seconds = `00`); seconds are accepted on read. Intervals are sorted by `in` when a file is written.
- Work across midnight is split into two days (one interval ending at 24:00, one starting at 00:00).
- Durations are **always calculated** from absolute instants, so daylight saving changes are handled correctly.

### 6.5 Write strategy

- On every change, the affected year file is **rewritten completely** (header plus all records, sorted). It holds at most 366 lines.
- Writes use `FileSystemWritableFileStream`, which applies changes only on `close()`, giving atomic replacement.
- `profile.json` is written with 2-space indentation; JSONL files contain one compact object per line.
- A file that couldn't be parsed completely is **never overwritten** (§11).

## 7. Calculations

All values are calculated in **minutes**, as integers. For the overtime and balance views, negative values are allowed. Display formats are defined in F8.

### 7.1 Daily target

```text
target(date) =
  0                      if date is outside the employment period of its year
  0                      if code(date) is null              (day not reported, as in Excel)
  0                      if dailyTarget(date) = 0            (non-working day)
  0                      if code(date) = p                   (public holiday)
  dailyTarget(date)      otherwise
```

`dailyTarget(date)` = the value for the weekday of `date` in the `schedule` entry with the latest `validFrom` ≤ `date`; 0 on a day off and before the first entry. A **working day** is a day with a daily target above 0.

Days without a reporting type count neither as target nor as worked time. This matches Excel and means that future and unreported days don't produce negative overtime.

### 7.2 Worked time

```text
worked(date) = 0                                                           outside the employment period
worked(date) = 0                                                           if code(date) is null (times without a code, as in Excel; warning, §10)
worked(date) = Σ duration(interval) + credit(code) × dailyTarget(date)     if the date is a working day
worked(date) = Σ duration(interval)                                        on non-working days and public holidays
```

- `duration(interval) = out − in` (absolute instants).
- `credit(code) × dailyTarget(date)` is rounded to whole minutes (½ × 8:23 = 4:12).
- **Open interval** (`out = null`):
  - on **today**: counts until now, in whole minutes; the live counter shows seconds (F4). The views update live, as the Excel `NOW()` formula does.
  - on a **past day**: the open interval counts 0, and the day is flagged "check-out missing" (§10). Its other intervals and the credit still count.
  - on a **future day**: counts 0, without a flag.
- `credit(code)` from §6.3. On non-working days and public holidays no credit is granted (deviation, §7.7).

### 7.3 Overtime

```text
overtime(date) = worked(date) − target(date)
```

This means:
- Work on a non-working day or a public holiday counts fully as overtime.
- Compensation (`c`) on a working day produces `−dailyTarget` and reduces the overtime balance.

### 7.4 Aggregations

| Value | Definition |
|---|---|
| Month / year target, worked, overtime | Sum of the daily values in the period |
| Overtime balance (year) | Sum of `overtime` over the year, plus `openingBalance.overtime` if `asOf` lies in that year |
| Overtime balance (year to date) | Sum of `overtime` from 1 January (or `employmentStart`) up to and including the selected date, plus `openingBalance.overtime` if `asOf` lies in that year |
| Decimal hours | minutes / 60, displayed with one decimal place (as in the Excel columns `[hh.h]`) |

The overtime balance is calculated **per year only** and is not carried over into the next year (Q3), as in Excel. There is no cross-year total. Vacation, by contrast, is carried over (§7.5).

### 7.5 Vacation

For each year `Y` with an entry in `profile.years`:

```text
level(date)       = schedule entry of date (§7.1).percentage / 100
employed(Y)       = Σ level(date) over the days from employmentStart to employmentEnd, inclusive
daysInYear(Y)     = 365 or 366
age(Y)            = Y − year(birthDate)                     (age reached in that year, as in Excel)
base(Y)           = vacationEntitlement[highest fromAge ≤ age(Y)].days      (full time)
additional(Y)     = Σ additionalVacation[year = Y].days    (not scaled)

entitlement(Y) = roundHalf( employed(Y) / daysInYear(Y) × base(Y) + additional(Y) )
roundHalf(x)   = floor(x × 2 + 0.5) / 2                     (nearest half day)

carryover(Y) = openingBalance.vacationDays if Y is the first year in profile.years from openingBalance.asOf on
             = balance(Y − 1)              if year Y − 1 exists in profile.years
             = 0                           otherwise

fullDay(date)   = Σ days of its schedule entry / level(date) / 5     (a vacation day at 100 %, e.g. 42:00 / 5 = 8:24)
booked(date)    = vacationDays(code) × dailyTarget(date) / fullDay(date), rounded to 0.01, on working days within the employment period only
booked(Y)       = Σ booked(date) over the days of Y
balance(Y)      = entitlement(Y) + carryover(Y) − booked(Y)
```

So a shorter day books its share of a vacation day: at 50 % with Mon and Tue 8:24 and Wed 4:12, `v` books 1 day on Monday and 0.5 on Wednesday. With the same hours on every working day at 100 %, every `v` books one day, as in Excel.

The view also shows **planned** vacation: booked days after today are listed separately from days already taken.

### 7.6 Overview (multi-year)

Equivalent of the Excel sheet *Overview*, one row per year, with the columns in two groups:

| Year | Working time (hh:mm): Target | Worked | **Overtime** | Vacation (days): Entitlement | Carryover | Booked | **Days left** |
|---|---|---|---|---|---|---|---|

*Overtime* and *Days left* are highlighted, since most users look for them. *Overtime* is the overtime balance of the year (§7.4), so it includes the opening overtime in the year of `asOf`. Each year links to its Year view. A year with day records but no entry in `profile.years` counts as fully employed for the working time and shows `–` in the vacation columns.

### 7.7 Deliberate deviations from Excel

| # | Excel behaviour | Chronos behaviour | Reason |
|---|---|---|---|
| D1 | Compensation is entered as `w` without times. | Separate code `c`. *chronos-migrator* turns `w` without times into `c`. | `w` without times can't be told apart from a forgotten entry; with `c`, Chronos can validate that `w` has times. |
| D2 | A missing check-out on a **past** day counts until now (formula `NOW()`), so the day grows indefinitely. | Counts 0 and is flagged as "check-out missing". | Avoids wrong totals. |
| D3 | Absence codes on weekends earn a credit and book vacation (e.g. `v` on a Saturday yields +8:24 overtime). | No credit and no vacation booking on non-working days and public holidays, plus a warning. | Fixes a calculation error. |
| D4 | Four check-in/out pairs per day. | Any number of pairs. | No artificial limit. |
| D5 | Input `7` means 00:07 (formula `TEXT(x,"00\:00")`). | `7` means 07:00 (F3). Applies to new input only; *chronos-migrator* keeps the Excel meaning (F10). | More intuitive. |
| D6 | Saturday and Sunday are fixed days off; one daily target. | Dated working hours per weekday with an employment level (default Monday to Friday, 100 %). | Part-time models |
| D7 | Only a vacation carryover typed into the first *Overview* row; no overtime opening balance. | Optional `openingBalance` (overtime and vacation days). | Taking over existing balances |
| D8 | A new year needs a copied sheet and a manual row in *Overview*. | New years are created automatically on the first entry (employment period defaults to the full year, editable); undoing that entry keeps the year. | Less manual work |

## 8. Storage layer

### 8.1 Interface

```ts
interface DataStore {
  readonly mode: "fs-access" | "fallback";
  readonly location: string;                      // name of the data folder, for display
  listUsers(): Promise<string[]>;
  readProfile(userId: string): Promise<Profile | null>;
  writeProfile(profile: Profile): Promise<void>;
  listYears(userId: string): Promise<number[]>;
  readYear(userId: string, year: number): Promise<YearFile>;
  writeYear(file: YearFile): Promise<void>;
  listFiles(userId: string): Promise<string[]>;    // all files of the user folder (Share, conflict copies)
  readText(userId: string, name: string): Promise<string>;
  deleteFile(userId: string, name: string): Promise<void>;
  changedFiles(userId: string): Promise<string[]>; // files changed since last read or written (§5.1)
}
```

`readYear` returns an empty year if the file doesn't exist. A write of a file changed elsewhere fails with `FileChangedError`, which the application layer resolves by merging (§5.1).

### 8.2 File System Access mode (primary)

1. On first start, the user clicks **"Select Chronos folder"**, which calls `showDirectoryPicker({ id: "chronos", mode: "readwrite" })`. The hint text asks the user to select the folder containing `chronos.html`. A web page can't learn where its own file lies, so the picker can't open that folder by default and the choice can't be restricted to it; the picker opens where it was last used. A folder without a `chronos*.html` file is refused with a message; for the right folder, `chronos-data` is created (or opened) directly, without another step. There is no other way to choose a data folder (no folder change in Settings or on later starts).
2. Chronos resolves the data root (§5) and stores the handle of the **data root** in IndexedDB, together with a readable label of the selection (e.g. `…\Chronos\chronos-data`). Browsers only reveal folder names, not full paths; the label is shown in the account menu of the top bar and in Settings. The top bar itself shows only the app version.
3. On later starts, the app loads the handle and calls `queryPermission()`. Browsers grant folder access per session, so it usually isn't `granted`: Chronos then shows a short start screen (*"Welcome, <name>!"*, the name of the last user kept in the local settings, or *"Welcome!"*; no setup steps) whose **"Open Chronos"** button calls `requestPermission()` (this needs a user gesture) and opens the last user. If the remembered folder no longer exists (moved, renamed or deleted) or doesn't answer within 3 seconds, Chronos explains this and returns to the folder selection; moving Chronos therefore means moving the whole folder and selecting it once again.
4. Missing folders and files are created with defaults.
5. Files are written one at a time. Changes made while a write of the same file is still queued are combined into one write. A write that fails because the file is briefly held by another process (OneDrive sync, virus scanner: `InvalidStateError`, `NoModificationAllowedError`) is retried up to three times (after 0.1, 0.3 and 1 s) before an error is shown. Closing or reloading the window while a change isn't written yet asks for confirmation; a value still being typed is committed first.

### 8.3 Fallback mode

Used when `showDirectoryPicker` isn't available or throws `SecurityError` or `NotAllowedError` (e.g. blocked by policy).

- **Load:** `<input type="file" multiple accept=".json,.jsonl">`. Files other than `profile.json`, `YYYY.jsonl` and conflict copies are ignored (§5); a data file without a user ID stops the loading with a message naming it.
- **Save:** changes are kept in memory and the changed files are downloaded on request (**Download changed files**) via `Blob` and `<a download>`, with the same file names. One download per edit would be unusable during manual entry.
- The UI shows a permanent notice: *"Fallback mode: changes are saved as downloads. Copy them into your data folder."*
- Unsaved changes are flagged, and the app warns on `beforeunload`.

### 8.4 Local settings (IndexedDB, not exchanged)

Like the day grid and the profile, a setting is saved as soon as it is changed (a list at once, the number field when it is left); an invalid value is marked and not saved. Ctrl+Z undoes a settings change (F2). The settings are stored as one object under the key `settings`, next to `dirHandle` and `dirLabel`, and are validated when read back (§11). Without IndexedDB they are kept in memory only, until the window is closed.

| Key | Description | Default |
|---|---|---|
| `userId` | own user ID | – (set on first start) |
| `displayName` | name of that user, for the greeting before the data folder is accessible (at most 200 characters) | – |
| `dirHandle` | data folder handle (own key) | – |
| `dirLabel` | readable label of the data folder, e.g. `…\Chronos\chronos-data` (own key, §8.2) | – |
| `csvSeparator` | `;` or `,` | `;` |
| `csvDecimalSeparator` | `.` or `,`, for the decimal columns of the CSV export | `.` |
| `dailyWarningHours` | warning threshold for worked time per day, 1–24 hours | `12` |

## 9. Functional requirements

### F1 – Initial setup

The first start is a workflow with a step indicator. The steps after *Start* have **Back** (entered values are kept) and one primary action; *Start* offers its choices as buttons. Step 1 creates the data folder at once (§8.2); nothing else is written before the user confirms with *Create profile*.

| Step | Content |
|---|---|
| 1 Data folder | Select the Chronos folder; `chronos-data` is created or opened at once (§8.2). Not shown in fallback mode (§8.3), where step 2 also offers loading existing files. |
| 2 Start | Open an existing profile of that folder, or create one: **Load Chronos files** (not in fallback mode, which loads files above the choices) or **Start with an empty profile**. |
| 3a Profile (empty start) | Name, birth date, first daily target (default `08:24`), working days (default Monday to Friday), employment level (default 100 %), vacation brackets at 100 % (default as in Excel: 25 / 28 from age 40 / 30 from age 50). The employment year is the current year, and the working hours start on 1 January of it. Different hours per weekday are entered later in Profile. |
| 4a Review | Summary of the profile. **Create profile** writes and opens Chronos. |
| 3b Files | Select `profile.json` and the `YYYY.jsonl` files, e.g. made by *chronos-migrator* (F10) or from a backup. The profile must be valid and its user ID not yet in the folder; the year files are checked and merged like an import (F11) and the summary is shown. **Create profile** (only without rejected files) writes the profile and the years and opens Chronos. |

`userId` has no input field. When leaving 3a, Chronos derives it from the name as `firstname-lastname` (middle names left out, umlauts as `ae`/`oe`/`ue`, `ß` as `ss`, other accents removed, e.g. *Anna Müller* → `anna-mueller`; a single name as it is; initial and last name if longer than 48 characters, e.g. `a-mueller`, cut to 48 if still longer; `user` if the name has too few Latin letters; `-2`, `-3` … appended if the ID exists in the folder). *Review* shows it for information; later it is shown in Profile (read-only) and in the account menu.

### F2 – Manual time entry (primary input)

Manual entry must be at least as fast as in Excel. Each day is a row in a grid, like the Excel year sheet:

| Date | Code | In 1 | Out 1 | In 2 | Out 2 | + − | Target: hh:mm \| hh.h | Worked: hh:mm \| hh.h | Overtime: hh:mm \| hh.h | Note | Actions |
|---|---|---|---|---|---|---|---|---|---|---|---|

Target, Worked and Overtime are group headers over two columns each: the time in `hh:mm` and in decimal hours `hh.h`, rounded to one digit (8:30 → 8.5); overtime has a sign in both (`+0:45`, `+0.8`). The `+ −` and *Actions* columns have no visible header (only a hidden one for screen readers). A hint under the grid explains the time input (`715` = 7:15, `7` = 7:00).

The same grid is used for a week in *Report times* and for each expanded month in *Year*; both behave identically.

Behaviour:

- Every time cell accepts keyboard input in the formats of F3. The value is parsed and normalised when the cell is left.
- Entering a field selects its whole content, by keyboard or by mouse click. This applies to every table with input fields (day grid, profile) and to the whole Profile form.
- **Arrow keys** move between cells like in Excel: Up/Down to the same column of the previous/next day, Left/Right to the previous/next field of the day. Left/Right move the caret instead while it is inside a partly edited value. **Tab / Shift+Tab** also move between cells; **Esc** discards the current input. **Enter** confirms a value typed into a time or note cell and moves to the cell on the right (it stays if the value is invalid); in the code cell it opens the code list. Without a typed value it does nothing.
- When a time is entered on a day without a code, the code is set to `w` automatically.
- The code cell (at most two characters) accepts the code typed directly (e.g. `vw`) or a selection from a list showing code, label and help text (§6.3). The list is filtered by the typed text: codes containing it (`w` → `w`, `vw`, `sw`, `ew`), or if there are none, reporting types with a label word starting with it (`h` → public holiday). Up/Down move in the open list, Enter or Tab takes the highlighted entry and saves it, a click takes and saves it. The list closes when the page scrolls or the window is resized; Esc closes it and discards the typed code. Hovering a code shows its label.
- **`+`** adds another pair of columns (D4). It is disabled while the row still has an empty In/Out pair.
- **`−`** removes the last pair of columns. At least two pairs are always shown, and the last pair can only be removed while it is empty on every day of the grid. Each grid (each week, each expanded month) has its own number of pairs.
- The warnings and errors of a day (§10) are shown as text in a line directly under its row, only while there are any; fields with errors are marked.
- The row shows worked, target and overtime immediately after each change, and the totals of the view are updated.
- A day row can be **cleared** completely (R6), after a confirmation.
- Non-working days and public holidays are shown greyed. Rows are coloured by category (§6.3); a row with warnings is tinted amber and one with errors red instead. Hovering a row darkens its own colour slightly.
- Today's date is semibold with a blue bar; days outside the employment period are hatched with the date in italics. Screen readers hear both with the date (N5).
- The column headers stay visible below the top bar while the page scrolls. A grid wider than the page scrolls sideways on its own.
- Every change is saved immediately (§6.5); no explicit save button is needed.
- **Ctrl+Z** undoes the last change of the session (a saved cell, check-in/out, clear, date range, a saved profile field or setting), **Ctrl+Y** or **Ctrl+Shift+Z** redoes it; a short message in the lower right corner, floating over the page, names the day (*N days* for a change of several days, or *profile change*, *settings change*; *Nothing to undo.* if there is none). Up to 100 changes are kept; an import that changes something and changes taken over from another window or machine (§5.1) clear them. The undone state is saved like any other change. While a value is being typed, and in fields that aren't saved on leaving (setup, export and import forms, the date range dialog, the missing check-out field), the browser's own undo applies.

### F3 – Time input formats

| Input | Result | Note |
|---|---|---|
| `715`, `0715` | 07:15 | as in Excel |
| `1630` | 16:30 | as in Excel |
| `7`, `07` | 07:00 | deviation D5 |
| `17` | 17:00 | |
| `7:15`, `07:15`, `7.15` | 07:15 | `.` is accepted as a separator |
| `24`, `2400`, `24:00` | 24:00 | only for **Out** |
| `.` or `n` | current time (rounded down to the minute) | shortcut |
| empty | removes the time | |

- Invalid input (e.g. `1275`, `25`, `7:5`, `abc`) is rejected with an inline error. The typed text stays marked in the field until it is corrected, cleared or discarded with Esc; the saved value is unchanged.
- Hours 0–23 (24 only as `24:00` for Out), minutes 00–59.
- The parser is a pure function `parseTimeInput(text, { end?, now? }): { ok: true; minutes: number | null } | { ok: false; error: string }` (`null` = empty input; `end` allows 24:00; `now` for `.` and `n`) with complete unit tests.

### F4 – Check-in / check-out

- *Report times* for the current week shows a large **Check in** / **Check out** button with the current state. Both labels have the same button width, so nothing next to it moves.
- Colours carry meaning: the button is always the blue primary action; the ring around the counter is grey-blue when not running and blue with a rotating arc while running (no animation with *reduced motion*).
- *Check in* adds an interval with `in = now` (rounded down to the minute) and `out = null`. If today has no code, it gets `w`.
- *Check out* sets `out = now`, **rounded up** to the next minute, on the open interval. A check-out a few seconds after the check-in therefore counts 1 minute.
- A check-in before the minute of the last check-out is over continues that interval instead of adding a new one, so repeated check-in/out within one minute stays at 1 minute.
- Only **one open interval** may exist at a time. If an open interval exists on a past day, check-in is blocked until it's corrected (a notice in *Report times* asks for the missing check-out time).
- A refused check-in or check-out shows its errors in today's row of the day grid, like typed times (an overlap as "Can't check in at HH:MM: it overlaps HH:MM–HH:MM."); they go once the day changes. A year file that can't be saved is an error toast instead.
- A check-in still running at midnight while Chronos is open is split (§6.4): the day ends at 24:00 and today continues from 0:00, with a short message. Chronos checks this every 5 seconds; after a pause of 5 minutes or more (the computer slept, or Chronos was closed), the open interval is a missing check-out instead. A shorter pause is no sleep: a background tab is checked only about once a minute.
- While checked in, today's worked time is shown as a live counter `H:MM:SS`, updated every second; otherwise as `H:MM`. Today's overtime and the balances are updated every minute.
- Times from check-in/out can be corrected afterwards like manual entries.

### F5 – Date range

- A dialog sets one reporting type for a date range (e.g. `v` from 2026-12-21 to 2026-12-31). The code is chosen with the same filtered code list as in the day grid (F2); it defaults to `v`, the range to the current week.
- Only **working days** within the employment period are changed; other days are skipped. The range must lie in the navigable months (F6) and start no earlier than the first daily target, so a typing error can't create an employment year far away (D8). *Cancel* and the close button always close the dialog, also with an empty or invalid date.
- Days in the range that already have times or a different code are listed. The user chooses whether to overwrite or skip them (skip by default). Overwriting removes the times and keeps the note.

### F6 – Views

| View | Content |
|---|---|
| **Report times** | The day grid (F2) of one week, from Monday to Sunday, with the week's overtime, the overtime balance and the vacation balance. The current week (the default) also has check-in/out with the live counter (F4), today's overtime, and the figures between *Check in* and the reporting-type legend; the legend is next to them from a window width of 1700 px (expanded) and collapsed below them otherwise. Other weeks show the same card without the counter and without check-in: the figures with *Go to current week* below them, and the legend next to them behind a divider (same widths as above); their overtime balance is the one up to their Sunday. *Set a date range…* (F5) is only offered under *Check in* (“Several days at once?”) in the current week. When a new week begins, the current week follows. |
| **Year** | One row per month: target, worked, overtime; the *Year* row totals them. Each month of the navigation range can be expanded to its day grid (F2), all start collapsed, and *All months* in the column header expands or collapses all of them. Above it, the panel *Summary* shows the number of days per reporting type in the layout of the legend (plus a row for compensation `c`), the vacation calculation next to it (entitlement + carryover − booked, split into taken and planned, = left; the codes that book vacation are tinted green) and the *Overtime balance* as a line chart: the running balance from the opening balance to the end of each month, y-axis in hh:mm, x-axis with the months, the latest month up to today labelled with its value, months after today (planned entries only) in a lighter colour, with a list of the values for screen readers. The vacation calculation and the chart need an employment period for the year; without one, a notice says so. |
| **Overview** | Multi-year table (§7.6) |
| **Profile** | Master data (F7) |
| **Settings** | Local settings (§8.4), data folder and sharing, CSV export, import (in this order) |

Navigation in Report times and Year:

- Previous/next arrows around the title (*Week 47*, ISO week number, or *2026*); the title keeps its width, so the arrows don't move. *Go to current week* returns to the current week. Clicking the year opens a picker with tiles of the navigable years.
- The range starts at the first month with entries (or the current month, whichever is earlier) and ends in December of next year, or at a later month that already has entries; weeks touching it are navigable. Arrows at the ends are disabled (their tooltip names the navigation range); an address outside the range opens the nearest week or year inside it. `#/year/YYYY/MM` opens the year with that month expanded; old `#/today` and `#/month/YYYY-MM` addresses open *Report times* and the year with that month expanded.

### F7 – Profile maintenance

- Edit name and birth date.
- Maintain the **working hours** as a matrix: one row per period with *Valid from*, the daily target for each weekday Monday to Sunday (typed like in the day grid, e.g. `8`, `412`; empty or `0` = day off), the weekly total (calculated) and the employment level in percent. *Add* copies the last row, valid from the first day of next month (or the day after the last row's *Valid from* if that is later; Monday to Friday 08:24 at 100 % if there is none); the rows are sorted by date when the focus leaves the section. A note explains that 100 % is full time and how vacation counts on shorter days.
- Maintain vacation brackets (for full time; a note says so) and additional vacation days per year (with remark).
- Maintain the employment period per year.
- Maintain the opening balance.
- As in the day grid, a change is saved when its field is left (a checkbox, an added or a removed row at once; Enter also saves) and immediately recalculates all views. The profile is validated as a whole: while it has errors, the fields concerned are marked and the errors, named by section and row, are listed in a message in the lower right corner (§10), so nothing in the form moves; nothing is saved, and leaving the page or closing the window asks first. Ctrl+Z undoes a saved profile change (F2); after a change that couldn't be saved, it first returns to the saved profile. There is no *Save* button.
- The vacation brackets are sorted by *From age*; a changed row moves to its place when the focus leaves the section, not while it is edited. *Add* proposes the age of the last row plus 10 with its number of days (0 / 25 if there is none).

### F8 – Display formats

| Value | Format | Example |
|---|---|---|
| Durations | `H:MM`, negative with a leading minus; overtime and balances positive with a leading plus | `9:09`, `-0:45`, `+0:45` |
| Durations > 24 h (totals) | hours are not padded, so they simply grow | `152:36` |
| Decimal hours | one decimal place; `.` in the views, the configured separator in the CSV export (§8.4) | `9.2` |
| Vacation days | one decimal place | `14.5` |
| Dates | `ddd, DD.MM.YYYY`; date inputs use the browser's format | `Fri, 20.11.2026` |

### F9 – CSV export

- Exports a selected period (*This month*, *This year* or a custom range), one row per day.
- Format: separator per setting (default `;`), **UTF-8 with BOM**, line endings **CRLF**, quoting per RFC 4180. A note starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so Excel doesn't run it as a formula.
- Columns: `Date;Weekday;Code;In1;Out1;…;InN;OutN;Worked;WorkedDecimal;Target;Overtime;OvertimeDecimal;Note`
  `N` is the largest number of pairs in the exported period (at least 4).
- One row for every date of the period, also for days without a record. Dates as `YYYY-MM-DD`, weekdays as English abbreviations, times as `HH:MM` (an open check-out stays empty); durations as in F8 but never with a leading plus, decimal columns with the decimal separator of the settings.
- File name: `chronos_<userId>_<from>_<to>.csv`

### F10 – Migration from *Time Logger v2.5*

Chronos has no Excel import. The separate tool **chronos-migrator** (a single offline HTML file with its own specification, `chronos-migrator/migrator-specification.md`) reads the workbook, shows a preview with the rows it couldn't interpret and a comparison with the totals stored in the workbook, and saves `profile.json` and the `YYYY.jsonl` files in the format of §6 (into `<folder>/<userId>/`, or as downloads). Its days carry the time of reading as `updatedAt`.

Chronos takes these files like any other Chronos files:

- at the first start with **Load Chronos files** (F1), which creates the profile with the years;
- for an existing profile with the same user ID in *Settings → Import and merge* (F11): the newer profile replaces the current one, and the days are merged (the imported ones are newer, so they win on every date they cover).

The deviations from Excel that the comparison of the tool lists are D2 and D3 (§7.7).

### F11 – Import, merge and sharing

- **Import** accepts `profile.json` and `<year>.jsonl` files (e.g. from a second machine, a backup or *chronos-migrator*, F10), also under their conflict-copy names (§5.1). Other file names and files of another user are rejected.
- Every file is validated (§10). Invalid files are rejected as a whole, with the reason shown (all structural errors; of the day rules of §10, the first five errors and the number of further ones).
- **Merge rules for days** (key: `userId` + `date`):
  1. Date unknown: add the record.
  2. Date known: the record with the later `updatedAt` wins.
  3. Same `updatedAt` but different content: the lexicographically larger canonical JSON wins, and the day is listed as a conflict.
- **Profile:** if the content differs (ignoring `updatedAt`), the whole profile with the later `updatedAt` wins; with the same `updatedAt`, the larger canonical JSON, as for days. A newer profile with the same content changes nothing. Before anything is overwritten, every differing field is listed with both values.
- A summary shows the days added, updated, unchanged and in conflict, and the files rejected. **Apply import** merges the files again, so days changed after the preview aren't overwritten. Without changes, *Nothing to change.* is shown instead.
- Import is **idempotent**: importing the same file twice changes nothing (a conflict won by the existing day is still listed, but there is nothing to apply).
- **Share** lists the files of the user's folder, so the user knows what to attach to an email. A ZIP export is optional (Q5).

## 10. Validation

| Rule | Severity |
|---|---|
| `out` ≤ `in` | error, can't save |
| Intervals overlap | error |
| Intervals not sorted by `in` | error (only in imported files; saving sorts them) |
| Time outside 00:00–24:00 of the day | error |
| Open interval on a past day | flagged "check-out missing"; the open interval counts 0 (D2) |
| More than one open interval | error |
| Times on a day without a code | warning; they don't count (§7.2) |
| Code with required times (`w`, `vw`, `sw`, `ew`) without intervals | warning; for `w` a button books the day as compensation (`c`) |
| Code without times (`c`, `v`, `s`, `sv`, `e`, `ev`) with intervals | warning; the times still count |
| Absence code on a non-working day | warning; no credit, no vacation booking (D3). On a public holiday the code is `p`, so no absence code can be set. |
| Date outside the employment period | error for a day with entries; such days count 0. Imports accept them (they may stem from a longer period), and saving a profile that leaves entries outside lists them as a warning. |
| Day with entries before the first working hours (`schedule[].validFrom`) | error; a profile whose first working hours start after the first employment start is rejected. |
| Worked time per day (including credit) > `dailyWarningHours` | warning |
| Vacation balance < 0 | warning in the Year and Report times views |
| Note > 500 characters or contains line breaks | error |

Warnings never block saving. Errors are shown inline at the field concerned.

Messages (saved, undone, not saved, export or settings errors) appear in the lower right corner, floating over the page, so the page never moves when one appears. Info and success messages disappear after 6 seconds; warnings and errors stay until they are dismissed or the cause is corrected.

## 11. Security and robustness

- **No network:** Content Security Policy in the built `chronos.html`:
  `default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'`
  (the build hashes the inlined script and styles, so no other inline code runs.)
- **Imported data is untrusted** (JSON and JSONL): all text is rendered with `textContent`, never `innerHTML`.
- Schema validation on every read; errors state the file name and line (or sheet and cell).
- A file that couldn't be parsed completely is never overwritten; the user sees the failing lines.
- Maximum file size: 10 MB, for imports and for files of the data folder.
- Local settings read back from the browser storage are validated, because other pages opened from `file://` may share it: unknown or invalid values fall back to the defaults, and a stored folder handle must be a directory handle.

## 12. Non-functional requirements

| ID | Requirement |
|---|---|
| N1 | Works offline: `dist/chronos.html` opens and runs without network access. |
| N2 | Single file, target size < 300 KB. |
| N3 | Start (open file to usable UI) < 1 s with 5 years of data. |
| N4 | Saving a change < 200 ms; recalculating all views < 100 ms. |
| N5 | Complete keyboard operation of the day grid (F2). Visible focus (a focus ring with at least 3:1 contrast against its background), labels on all fields, text contrast ≥ WCAG AA (4.5:1, also for muted text on tinted rows). Colour coding is never the only carrier of information: codes are always shown as text, today and days outside the employment period also have a typographic or pattern cue and are named for screen readers, and the chart has a text list. A skip link leads to the content. |
| N6 | UI language: English for v1 (Q2). |
| N7 | Unit test coverage of lines, statements and functions ≥ 90 % for `src/domain` and ≥ 80 % for `src/export`; branches ≥ 85 % and ≥ 70 %. Checked by `npm run coverage`. |

## 13. Milestones

| Milestone | Content | Done when | Status |
|---|---|---|---|
| **M0 – Feasibility** | Minimal HTML file testing `showDirectoryPicker`, writing, reading back and reconnecting after a restart on the corporate workstation. | All tests pass on a local folder and on OneDrive | **Done** 2026-11-20 (Edge 157) |
| **M1 – Domain** | Model, reporting types, time input parser, calculations, vacation, validation; all with unit tests | Reference cases in §14 green | **Done** |
| **M2 – Storage & setup** | Single-file build, `DataStore` (both modes), serialization, setup (F1), profile (F7) | Write → read round trip reproduces identical files | **Done** |
| **M3 – Manual entry** | Day grid (F2, F3) in *Report times* and *Year*; date range (F5) | A full month can be entered by keyboard only | **Done** (GUI test) |
| **M4 – Check-in/out & views** | Check-in/out (F4) in *Report times*; Year and Overview views (F6), display formats (F8) | Totals match the reference cases | **Done** |
| **M5 – Migration** | Loading the files of *chronos-migrator* (F1, F10) | The generated files of a workbook open as a new profile | **Done** (GUI test); the workbook check belongs to *chronos-migrator* |
| **M6 – Exchange & export** | Import/merge and sharing (F11), CSV export (F9) | Idempotent import; CSV opens correctly in Excel with Swiss settings | Implemented; **open:** CSV check in Excel (§14.3) |
| **M7 – Polish** | Accessibility (N5), error messages, performance (N3, N4) | Acceptance criteria in §14 met | Implemented; **open:** manual checks in §14.3 |

## 14. Acceptance criteria and reference cases

### 14.1 Calculation reference cases

Profile: daily target `08:24` Monday–Friday at 100 %, birth date 1980-01-01, brackets 25 / 28 (from 40) / 30 (from 50).

| # | Date | Code | Intervals | Worked | Target | Overtime | Vacation |
|---|---|---|---|---|---|---|---|
| 1 | Thu 2026-11-19 | `w` | 07:15–12:00, 12:45–17:09 | 9:09 | 8:24 | +0:45 | 0 |
| 2 | Mon 2026-11-23 | `v` | – | 8:24 | 8:24 | 0:00 | 1 |
| 3 | Tue 2026-11-24 | `vw` | 07:30–11:42 | 8:24 | 8:24 | 0:00 | 0.5 |
| 4 | Sat 2026-11-21 | `w` | 09:00–11:00 | 2:00 | 0:00 | +2:00 | 0 |
| 5 | Wed 2026-11-25 | `c` | – | 0:00 | 8:24 | −8:24 | 0 |
| 6 | Fri 2026-12-25 | `p` | – | 0:00 | 0:00 | 0:00 | 0 |
| 7 | Sun 2026-11-22 | `v` | – | 0:00 | 0:00 | 0:00 | 0 (warning, D3) |
| 8 | Thu 2026-11-26 | `sw` | 13:00–17:12 | 8:24 | 8:24 | 0:00 | 0 |
| 9 | Fri 2026-11-27 | – | – (or 07:00–12:00 without a code) | 0:00 | 0:00 | 0:00 | 0 (not counted) |
| 10 | Sun 2026-10-25 | `w` | 01:30–03:30 (DST change) | 3:00 | 0:00 | +3:00 | 0 |

Vacation entitlement:

| # | Year | Employment | Age | Base | Additional | Entitlement |
|---|---|---|---|---|---|---|
| 11 | 2026 | 01.01.–31.12. | 46 | 28 | 0 | 28.0 |
| 12 | 2026 | 01.07.–31.12. (184 days) | 46 | 28 | 0 | 14.0 (184/365 × 28 = 14.12) |
| 13 | 2030 | 01.01.–31.12. | 50 | 30 | 1 | 31.0 |
| 14 | 2026 | 01.04.–31.12. (275 days) | 46 | 28 | 0 | 21.0 (275/365 × 28 = 21.10) |
| 15 | 2026 | 01.01.–31.12. at 50 % | 46 | 28 | 1 | 15.0 (365 × 0.5 / 365 × 28 + 1) |
| 16 | 2026 | 100 % until 30.06., 60 % from 01.07. | 46 | 28 | 0 | 22.5 ((181 + 184 × 0.6) / 365 × 28 = 22.35) |

Part time (50 %: Mon and Tue 8:24, Wed 4:12, a vacation day is 42:00 / 5 = 8:24):

| # | Date | Code | Worked | Target | Vacation |
|---|---|---|---|---|---|
| 17 | Mon 2026-11-16 | `v` | 8:24 | 8:24 | 1 |
| 18 | Wed 2026-11-18 | `v` | 4:12 | 4:12 | 0.5 |
| 19 | Wed 2026-11-18 | `vw`, 08:00–10:06 | 4:12 | 4:12 | 0.25 |
| 20 | Thu 2026-11-19 | `v` | 0:00 | 0:00 | 0 (day off, warning) |

### 14.2 Functional acceptance criteria

1. `dist/chronos.html` opens in Edge from a local folder with network disabled, and all functions work.
2. A full month can be entered in an expanded month of the Year view by keyboard only, using inputs like `715`, `1200`, `1245`, `1709`.
3. After a browser restart, an open check-in is still active and shows the correct elapsed time.
4. An open interval on a past day is flagged and doesn't count; check-in is blocked until it's corrected.
5. The date range dialog for `v` from 2026-12-21 to 2026-12-31 counts the 9 working days Mon 21.12.–Thu 31.12. Days already marked `p` (e.g. 25.12.) are listed as conflicts and skipped by default, so 8 days are booked.
6. The files made by *chronos-migrator* open at the first start with *Load Chronos files*; files of another user or with invalid days are rejected and nothing is created.
7. The CSV export opens in Excel by double-click with correct columns, umlauts and durations.
8. Importing exported files on a second machine yields identical views; a second import reports "0 added, 0 updated".
9. A file with `schemaVersion: 2` is rejected with a clear message and isn't overwritten.
10. A note containing `<script>alert(1)</script>` is displayed as plain text.
11. If `showDirectoryPicker` is unavailable, the app switches to fallback mode and shows the notice.

### 14.3 Test coverage of the acceptance criteria

| Criterion | Automated test | Manual check needed |
|---|---|---|
| 1 | GUI tests open `dist/chronos.html` from disk and fail on any network request or CSP violation | Real data folder (local and OneDrive) without network |
| 2, 4, 5, 10, 11 | GUI tests | – |
| 3 | – (needs a real browser restart) | Check in, restart Edge, check the counter |
| 6 | GUI test (setup with Chronos files) | Files of a real workbook from *chronos-migrator* |
| 7 | Unit and GUI tests of the CSV format (BOM, CRLF, columns) | Open the file in Excel with Swiss settings |
| 8 | Unit test (merge rules) and GUI test (second import: 0 added, 0 updated) | Second machine via OneDrive |
| 9 | Unit tests | – |

## 15. Open questions

| # | Question | Default until decided |
|---|---|---|
| Q1 | Is project or activity tracking needed in addition (as in spec v0.1)? | **Decided:** no |
| Q2 | UI language: English, German or both? | English (the Excel workbook is in English) |
| Q3 | Is the overtime balance carried over into the next year, or reset? | **Decided:** per year only, no carryover |
| Q4 | Should public holidays be preloadable from a list (e.g. per canton) instead of being entered manually? | Manual, as in Excel |
| Q5 | ZIP export for sending by email (would add `fflate` as a dependency)? | v1.1 |
| Q6 | Are the deviations D1–D8 acceptable, especially D1 (new code `c`) and D3 (no absence credit on non-working days)? | **Decided:** yes, all approved |
| Q7 | UI framework (plain DOM vs. Preact)? | **Decided:** plain DOM, no framework |
| Q8 | Is the HTML app approved by IT security for use on corporate workstations (C9)? | **Decided:** approval not required |

---

## 16. Reconstruction reference: logic, files and build

This section and §17 add the details that sections 1–15 leave open. Texts in quotes are shown verbatim; they deliberately mix `’` and `'` and must be kept as written. `<date>` is `Ddd, DD.MM.YYYY` (e.g. `Fri, 20.11.2026`), `<short>` is `DD.MM.YYYY`, and `plural(n, word)` gives `1 word` or `n words`.

### 16.1 Build and packaging

| Item | Value |
|---|---|
| `index.html` | `<!doctype html>`, `<html lang="en">`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<title>Chronos</title>`; body: `<div id="app"><p class="loading">Starting Chronos…</p></div>`, `<noscript>Chronos needs JavaScript.</noscript>`, `<script type="module" src="/src/main.ts">`. `main.ts` imports the CSS and runs `new Setup(#app).start()`. |
| Vite config | Plugins in this order: `favicon()`, `viteSingleFile()`, `finish()`. `base: './'`, `build.target ['chrome129', 'edge129']`, `modulePreload.polyfill: false`, `outDir dist`, `emptyOutDir: true`. `process.env.TZ = 'Europe/Zurich'` for the whole process (tests). |
| Favicon plugin (dev and build) | Reads `assets/chronos-icon.svg`, removes `<title>`, `<desc>`, ` role="…"`, ` aria-labelledby="…"` and whitespace between tags, trims, replaces `"` by `'`, URL-encodes only `% # < > { }` CR LF TAB, and inserts `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,…">` after `</title>` (fails if the marker is missing). The same data URL is used for the brand and setup icons. |
| Finish plugin (build only, `closeBundle`) | Reads `dist/index.html`, hashes the content of every inline `<script>` and `<style>` as `'sha256-<base64>'` (fails if one kind is missing), fills the CSP of §11, inserts `<meta http-equiv="Content-Security-Policy" content="…">` after `<meta charset="utf-8">`, writes `dist/chronos.html` and deletes `index.html`. |
| Version | `__CHRONOS_VERSION__` = the `version` of `package.json` (currently `1.0.0`), shown as `v1.0.0` in the top bar. |
| Scripts | `dev` = `vite`; `build` = `npm run typecheck && vite build`; `typecheck` = `tsc --noEmit && tsc --noEmit -p src`; `test` = `vitest run`; `coverage` = `vitest run --coverage`; `test:gui` = `npm run build && playwright test`; `lint` = `eslint .` |
| Dependencies | No runtime dependency. Development: vite 8, vite-plugin-singlefile 2, vitest 5 with @vitest/coverage-v8, typescript 6, eslint 10 with typescript-eslint 8, @playwright/test, happy-dom (DOM for unit tests). |
| Coverage scope | `src/domain/**`, `src/export/**`, `src/storage/serialization.ts`, `src/app/**`; thresholds as N7. |
| GUI tests | Playwright with the installed Edge (`channel: msedge`), 4 workers, viewport 1500 × 1000, locale `en-GB`, time zone `Europe/Zurich`, clock fixed to 2026-11-20 09:30. A fake data folder replaces the File System Access API; every test fails on a network request, a CSP violation or a page error. |

### 16.2 Constants and types

| Constant | Value |
|---|---|
| `SCHEMA_VERSION` | `1` (profile, year header, marker file) |
| `USER_ID_PATTERN` | `^[a-z0-9_-]{2,48}$` (`USER_ID_MAX` 48) |
| `MIN_YEAR` / `MAX_YEAR` | 1900 / 2999 |
| `MINUTES_PER_DAY` | 1440 |
| Note length | 500 UTF-16 code units |
| File size limit | 10 × 1024 × 1024 bytes, shown as `10 MB` |
| Undo history | 100 changes |
| Write retries | after 100, 300 and 1000 ms (at most four attempts) |
| `displayName` in local settings | cut to 200 characters when read |

| Type | Fields |
|---|---|
| `Interval` | `{ in: string; out: string \| null }` |
| `DayRecord` | `{ type: 'day'; date; code: ReportingTypeCode \| null; intervals; note?: string; updatedAt }`. `note` may be missing in files; Chronos always writes it (`''`). |
| `YearFile` | `{ header: { type: 'header'; schemaVersion; userId; year }; days: DayRecord[] }` |
| `WorkSchedule` | `{ validFrom; days: (string \| null)[7], Monday first; percentage }` |
| `AdditionalVacation` | `{ year; days; remark?: string }` |
| `OpeningBalance` | `{ asOf; overtime: 'HH:MM'; vacationDays }`, all three required when present |
| `Clock` | `{ today: 'YYYY-MM-DD' (local); now: epoch ms }`, passed in, so the domain stays pure |
| `DayResult` | `date, code, targetDay (employed and working day and code ≠ p), workingDay, employed, target, worked, overtime, vacationDays, missingCheckout, running` |
| `VacationYear` | `year, entitlement, carryover, booked, taken (date ≤ today), planned (date > today), balance` |
| `Issue` | `{ severity: 'error' \| 'warning'; code; message; interval?: index; field?: 'code' \| 'in' \| 'out' \| 'note' \| 'date' }` |

Profile rules in addition to §6.2: `displayName` may be any string, also empty; `percentage` is any finite number above 0 and at most 100; `openingBalance.overtime` matches `-?\d{1,3}:[0-5]\d`; `additionalVacation.days` and `openingBalance.vacationDays` may be negative; only the bracket `days` must be ≥ 0.

### 16.3 Time, formats and time input

| Function | Rule |
|---|---|
| `isDate` | `^\d{4}-\d{2}-\d{2}$`, year 1900–2999, a real Gregorian date |
| `isInstant` | `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z\|[+-]\d{2}:\d{2})$` and `Date.parse` finite. Seconds are required, fractions accepted. |
| `toLocalIso` | `YYYY-MM-DDTHH:MM:SS±HH:MM` with the local offset; offset 0 is `+00:00`, never `Z` |
| `instantAt(date, minutes)` | Local `new Date(y, m − 1, d, 0, minutes)` → `toLocalIso`; 1440 is 00:00 of the next day. On DST days the JavaScript rules apply (a nonexistent time moves forward, an ambiguous one takes the first occurrence). |
| `minutesOnDay(instant, date)` | Local `hours × 60 + minutes` if the instant lies on `date`; 1440 if it is exactly 00:00 of the next day; otherwise `NaN` |
| Durations | `round((out − in) / 60 000)`; an open interval today counts `max(0, floor((now − in) / 60 000))` |
| Check-in / check-out time | `truncateToMinute(now)` / `ceilToMinute(now)` (an instant exactly on a minute is unchanged) |
| `weekday`, `weekStart` | ISO: 1 = Monday … 7 = Sunday; the week starts on Monday |
| `isoWeek` | `thursday = date + (4 − weekday)`; week = `floor(days from 1 January of thursday's year to thursday / 7) + 1` |
| `parseHhMm` | Trimmed text `^(-)?(\d{1,3}):([0-5]\d)$`, otherwise `null` |
| `formatHhMm` | `HH:MM`, at least two hour digits, `-` if negative (files, schedule values, CSV times) |
| `formatDuration(m, signed)` | `[-\|+]H:MM`, hours unpadded; `+` only if `signed` and > 0; zero never has a sign |
| `formatClock(s)` | `[-]H:MM:SS` |
| `formatDecimalHours(m, sep, signed)` | `tenths = round(\|m\| / 6)`, shown as `tenths / 10` with one decimal; `-` if `m < 0`, `+` if `signed` and `m > 0`, both only if `tenths > 0` (never `-0.0`); `.` replaced by `sep` |
| `formatDays` | one decimal place |
| `formatDateLong` / `formatDateShort` | `Ddd, DD.MM.YYYY` / `DD.MM.YYYY`, weekdays `Mon Tue Wed Thu Fri Sat Sun` |
| `formatScheduleDays` | Neighbouring weekdays with the same target are grouped with an en dash, days off are left out, groups joined with `, `: `Mon–Tue 8:24, Wed 4:12` |

**Time input (`parseTimeInput`, F3).** The text is trimmed and lowercased, then:

1. Empty → `minutes: null`.
2. `.` or `n` → the hours and minutes of `now`.
3. `^(\d{1,2})[:.](\d{2})$` → hours and minutes; otherwise `^\d{1,4}$` with 1–2 digits as hours and 3–4 digits as `floor(n / 100)` hours and `n mod 100` minutes; anything else is an error.
4. Minutes > 59 → error (checked before the 24:00 rule, so `2460` reports the minutes).
5. `24:00` → 1440 if `end`, otherwise an error.
6. Hours > 23 → error.

| Case | Message (`X` = the trimmed input) |
|---|---|
| Not a time | “X” isn't a time. Use e.g. 715, 7:15 or 7. |
| Minutes | Minutes must be 00–59 (“X”). |
| 24:00 as check-in | 24:00 is only allowed as a check-out time. |
| Hours | Hours must be 0–23 (“X”). |

### 16.4 Calculation details

- `scheduleOn(date)` = the entry with the greatest `validFrom ≤ date`; `dailyTarget = parseHhMm(days[weekday − 1]) ?? 0`; `weekTarget = Σ days`; `fullDay = weekTarget / (percentage / 100) / 5`, not rounded.
- `credit = round(credit(code) × dailyTarget)`, only on a target day. `worked = employed and code ≠ null ? Σ intervals + credit : 0`; `target = code ≠ null and target day ? dailyTarget : 0`.
- `vacationDays(day) = round(vacationDays(code) × dailyTarget × 100 / fullDay) / 100`, only on a target day; `booked`, `taken` and `planned` are unrounded sums of these values.
- Entitlement: each date from `employmentStart` to `employmentEnd` adds `(scheduleOn(date)?.percentage ?? 0) / 100`, so days before the first schedule entry add 0. A year without an entry in `profile.years` has entitlement 0. `base` = the bracket with the highest `fromAge ≤ year − year(birthDate)`, or 0 if there is none.
- Opening year = the smallest `profile.years[].year ≥ year(asOf)`; its carryover is `openingBalance.vacationDays`, whatever earlier years hold. Opening overtime = `parseHhMm(openingBalance.overtime)`, added only in `year(asOf)`.
- Live counter: `workedSeconds` = worked × 60 with the open interval replaced by its elapsed whole seconds (running, employed days with a code only).
- `isAbsence(code)` = credit > 0 or vacation days > 0 (`v vw s sw sv e ew ev`).
- `codeCounts` counts the results with a code.
- The application caches the year results per change counter and day; today's result is evaluated anew while it has an open interval. Single days (day grid, Report card) are read from this cache, and their issues reuse its worked time.

### 16.5 Validation messages

**Day rules** (`dayIssues`, in this order; a day is *empty* if it has no code, no intervals and an empty or missing note):

| Code | Severity | Field | Condition | Message |
|---|---|---|---|---|
| `outside-employment` | error | date | not employed, day not empty | The date is outside the employment period, so it doesn’t count. |
| `no-target` | error | date | before the first `validFrom`, day not empty | There are no working hours before `<short>`. Add them in Profile. |
| `outside-day` | error | in | check-in minute not in [0, 1440) | Check-in must lie on this day. |
| `outside-day` | error | out | check-out minute not in (0, 1440] | Check-out must lie on this day (24:00 at the latest). |
| `out-before-in` | error | out | out ≤ in | Check-out must be after check-in. |
| `unsorted` | error | in | `in[i] < in[i − 1]` | Intervals must be sorted by check-in. |
| `overlap` | error | in | previous interval open or `in[i] < out[i − 1]` (touching is allowed) | Intervals overlap. |
| `several-open` | error | – | more than one open interval | Only one interval can be open (without check-out). |
| `missing-checkout` | warning | out | one open interval on a past day | Check-out missing. The open check-in counts 0 until it is entered. |
| `times-missing` | warning | code | code requires times, none given | `w`: Workday without times. Others: “`<code>`” needs check-in/out times. |
| `times-unexpected` | warning | code | code expects no times, has some | “`<code>`” doesn't expect times; they still count. |
| `absence-day-off` | warning | code | absence code on a non-working day (not with `no-target`) | Absence on a non-working day: no credit and no vacation booked. |
| `no-code` | warning | code | intervals without a code | Times without a reporting type don’t count. Choose a code. |
| `long-day` | warning | – | worked > `dailyWarningHours × 60` | More than N hours worked. |
| `note-length` | error | note | longer than 500 | The note is longer than 500 characters. |
| `note-lines` | error | note | contains CR or LF | The note must be a single line. |
| `file-unreadable` | error | – | the year file couldn't be read | YYYY.jsonl couldn't be read, so changes in YYYY can't be saved. |
| `not-checked-in` | error | – | check-out without an open interval | You are not checked in today. |

**Profile** (`validateProfile`, all errors collected; `i` = list index):

| Condition | Message |
|---|---|
| not an object | the profile must be a JSON object |
| `schemaVersion` missing or not an integer ≥ 1 (reported alone) | schemaVersion is missing or invalid |
| `schemaVersion` too new (reported alone) | schemaVersion N is newer than this version of Chronos supports (1). Update Chronos. |
| `userId` | userId must match [a-z0-9_-]{2,48} |
| `displayName` | displayName must be a string |
| `birthDate` | birthDate must be a date (YYYY-MM-DD) |
| `schedule` empty | schedule needs at least one entry |
| `validFrom` (rest of the entry skipped) | schedule[i].validFrom must be a date |
| duplicate `validFrom` | schedule: YYYY-MM-DD is listed twice |
| not seven `days` | schedule[i].days needs seven entries, Monday first |
| day value not null and not 0 < HH:MM ≤ 24:00 | schedule[i]: Mon must be HH:MM (up to 24:00) or empty |
| all days null | schedule[i] needs at least one working day |
| `percentage` | schedule[i].percentage must be 1–100 |
| brackets empty | vacationEntitlement needs at least one entry |
| bracket invalid | vacationEntitlement[i] needs fromAge (whole number) and days (steps of 0.5) |
| no bracket from age 0 | vacationEntitlement needs an entry with fromAge 0 |
| `additionalVacation` not a list | additionalVacation must be a list |
| additional entry invalid | additionalVacation[i] needs year (1900–2999) and days (steps of 0.5) |
| remark not a string | additionalVacation[i].remark must be a string |
| `years` not a list | years must be a list |
| year entry invalid | years[i] needs year (1900–2999), employmentStart and employmentEnd |
| duplicate year | years: YYYY is listed twice |
| period outside its year | years[i]: the employment period must lie in YYYY |
| start after end | years[i]: employmentStart is after employmentEnd |
| first `validFrom` after the first `employmentStart` | schedule: the first working hours must be valid from YYYY-MM-DD (start of the employment in YYYY) or earlier |
| `openingBalance` invalid | openingBalance needs asOf (date), overtime (HH:MM) and vacationDays (steps of 0.5) |
| `updatedAt` | updatedAt must be an ISO 8601 timestamp |
| another `userId` on save | The user ID cannot be changed. |

**File structure** (year files): the first line must be the header ({"type":"header",…}) · the `schemaVersion` messages above · header userId is invalid · header year is invalid · expected a day record ({"type":"day",…}) · date must be YYYY-MM-DD · date YYYY-MM-DD isn't in YYYY · unknown code `<JSON of the value>` · intervals must be a list · intervals[i] needs in (timestamp) and out (timestamp or null) · note must be a string · updatedAt must be an ISO 8601 timestamp · belongs to user “X”, expected “Y” · contains year X, expected Y · YYYY-MM-DD appears twice · the file is empty (header missing) · invalid JSON (`<parser message>`).

### 16.6 Files and storage

**Parsing.** `DataFileError(fileName, problems)` has the message `<fileName>: <problems joined "; ">`, each problem `line N: <message>` (1-based physical line) or just the message. A year file is read line by line: the BOM is stripped, lines split on `\r?\n`, blank lines skipped. Invalid JSON before the header or an invalid header stops parsing; errors in later lines (invalid JSON included) are collected; any problem rejects the file. Days are sorted by date. A profile is parsed as JSON and validated with `validateProfile`.

**Serialization.** Profile: `JSON.stringify(profile, null, 2) + "\n"`. Year file: the header, then the days sorted by date with their intervals sorted by `in`, one compact `JSON.stringify` per line, joined with `\n`, ending with `\n`. Property order is the insertion order; unknown properties are kept by spreading the objects (R4).

**File names.** `^(\d{4})\.jsonl$` (year), `profile.json`, conflict copies `^(?:\d{4}-.+\.jsonl|profile-.+\.json)$`; `isDataFileName` accepts all three.

**Change tracking (`TextStore`, both modes).** The store remembers per `userId/name` the text last read or written (`null` = file didn't exist), and the files that failed to parse. Saving:

1. A file that failed to parse: `<name> couldn't be read completely and is not overwritten. Fix or remove the file first.`
2. The file is read again; if its text differs from the remembered one: `FileChangedError` `<name> was changed outside this window.`
3. Otherwise it is written and remembered.

`changedFiles` compares `profile.json` and the year files of the user folder with the remembered texts (read errors ignored). `readText` of a missing file fails with `<name> not found`; `listYears` returns the year files sorted.

**File System Access store.** A `DOMException` `NotFoundError` or `TypeMismatchError` means "doesn't exist". Read errors: too large → `the file is larger than 10 MB`; `NotAllowedError` / `SecurityError` → `No permission to read <name>. Reload Chronos and allow access to the folder.`; any other → `File not available offline: <name>. Set the Chronos folder to “Always keep on this device”.` A write is `getFileHandle(create)` → `createWritable` → `write` → `close` (`abort` on error); the user folder is created on write. The marker file is compact JSON with a final newline; a wrong `type` gives `not a Chronos marker file`. Creating the data root fails with `Chronos couldn’t create “chronos-data” with chronos.json in “<folder>”: <message> (<name>). Check that you may create and change files in this folder, then select it again.` `listUsers` returns the matching subfolders sorted, `listFiles` all files of the user folder sorted; `location` is the stored label, else the folder name.

**Fallback store.** `location` is `loaded files`. Loading keeps only data file names (none left: `No Chronos files selected. Select profile.json and the YYYY.jsonl files of your folder.`), reads the user ID from the profile JSON or the first line of a year file (`<name>: no user ID found`) and loads all files or none. A write marks the file changed; *Download changed files* downloads every changed file and clears the marks.

**Local settings (IndexedDB).** Database `chronos`, version 1, object store `settings` with the keys `settings`, `dirHandle`, `dirLabel`; writing `undefined` deletes a key. If the database can't be opened, an in-memory map is used. Reading validates: `csvSeparator` is `,` only if stored as `,`, else `;`; `csvDecimalSeparator` is `,` only if stored as `,`, else `.`; `dailyWarningHours` must be a number from 1 to 24 (fractions allowed), else 12; `userId` must match the pattern; `displayName` must be a string. A folder handle is accepted only with `kind === 'directory'` and a `queryPermission` function; the label must be a string.

### 16.7 Application layer

**Write queue.** All writes run one after another in one chain, keyed `profile` and `year:<YYYY>`. A change for a key whose write hasn't started yet replaces the queued content. `saving` is true while writes are queued or running. A failed write notifies the error listeners (the Shell shows `Saving failed: <message>`). On `FileChangedError`, the profile or year is merged (below): if the disk profile wins, it is taken over and nothing is written; a merged year is written if memory is ahead.

**Merging on write and sync.** Profile: the file is read again; if it is missing or of another user, memory wins; if the disk profile wins (`compareProfiles`), it is taken over and the undo history is cleared. Year: the file is read again (a parse error marks the year unreadable), then `mergeDays(disk, memory)` with memory as the incoming side. If the merged days differ from memory, memory is replaced, the history cleared and missing years added to the profile; if memory added, updated or won a conflict on some day, the merged year is written.

**Sync** (§5.1) runs on window `focus`, on `visibilitychange` to visible and every minute while visible; concurrent calls share one run. It runs in the write queue, after the writes queued before it, then merges every changed file as above (unreadable years skipped, errors reported per file) and shows one message: `Changes made in another window or on another machine were taken over (<names joined ", ">).`

**Day changes.**

- `saveDay(date, patch)`: refused with `file-unreadable` for an unreadable year; the candidate takes the patch fields, sorts the intervals, keeps the note if the patch has none, sets `updatedAt` = now; if the patch has no code, sets intervals and the code would be empty, the code becomes `w`. Day errors (§16.5) refuse the save; an unchanged content or a new empty day is no change.
- `clearDay`: no change if the day doesn't exist or is empty; otherwise code `null`, no intervals, note `''`.
- `checkIn`: refused with the earliest past date that has an open interval, or if today already has one. If the last interval ended at `ceilToMinute(now)`, it is reopened; otherwise a new interval starts at `truncateToMinute(now)`. Today gets `w` only if it has no code. If the new check-in lies in a closed interval, its `overlap` error reads "Can't check in at HH:MM: it overlaps HH:MM–HH:MM."
- `checkOut`: `out = ceilToMinute(now)` on today's open interval; `setCheckOut(date, minutes)` sets `out = instantAt(date, minutes)` (the missing check-out field).
- `continueAfterMidnight(date)`: only if today is the next day, `date` has an open interval and neither year is unreadable. The old interval ends at 00:00 of today; today gets an interval from 00:00 (and `w` if it has no code). Both days are saved as one undo step.
- Date range: only working days in the employment period are considered; a day conflicts if it has intervals or another code. Applying skips unreadable years, conflicts not chosen for overwriting and days that already have the code without times; it sets the code, removes the intervals, keeps the note, and records one undo step.
- New years (D8): after every change, the years touched get an employment period from 1 January to 31 December if the profile has none; the profile is written, and this isn't recorded for undo. The same happens after imports and sync merges.
- Navigation range: from the earlier of the current month and the first month with a non-empty day, to the later of December of next year and the last month with a non-empty day.

**Undo.** A change is one of: days (before and after records; a date without a record has an empty placeholder as *before*, so undo writes an empty record), profile (before, after), settings (before, after). A new change clears the redo stack; beyond 100 the oldest is dropped. A profile change is recorded only if `compareProfiles` finds differences; a settings change only if the separator, the decimal separator or the warning hours changed. Replaying writes the profile and days with a new `updatedAt` and restores only those three settings (user ID and name stay). The history is cleared by an import that changes something and by changes taken over from elsewhere.

**Other texts.** `No profile found for “<userId>”.` · `<fileName> couldn't be read:` followed by the problems (notice for a `DataFileError`).

**Import plan (F11).**

1. Files whose name isn't a data file name: `not a Chronos file name (profile.json or YYYY.jsonl)`; too large: `the file is larger than 10 MB`.
2. Profile files (`.json`, conflict copies included) in the given order: parse errors reject the file with the parse message; another user: `belongs to user “X”`. The winning profile is the last one for which `compareProfiles(winner, incoming).incomingWins`; its differences are listed against the current profile.
3. Year files (`.jsonl`; the year is the first four characters of the name) are parsed for the user and year, then checked with `dayIssues` against the winning profile, ignoring warnings and `outside-employment`. The day errors are listed as `<date>: <message>`, the first five joined with `; ` plus ` (and N more)`. An unreadable existing year: `the existing YYYY.jsonl couldn't be read`. Several files of one year are merged one after another, their summaries added.
4. A year is *changed* if the merged list has another length or contains a record that isn't an existing one. The import *has changes* if the profile wins or a year changed. Applying replaces the profile (clearing the history) and the changed years, writes them and adds missing years.

**Load Chronos files (F1).** The setup reads the files like an import (size limit), requires a file named `profile.json` ("Select profile.json together with the YYYY.jsonl files."), parses it and refuses a user ID that already exists in the folder. The other files go through the same import plan, with the parsed profile as the current profile and no existing days, so every valid day counts as added. *Create profile* creates the profile (`ChronosApp.create`), applies the plan like *Apply import* and waits for the writes before opening Chronos.

### 16.8 Merge and user ID

**Canonical JSON.** Object keys sorted by UTF-16 code units, properties with the value `undefined` left out, no spaces; arrays keep their order; primitives as `JSON.stringify`. *Content without timestamp* = canonical JSON with `updatedAt` set to `''`.

**`mergeDays(existing, incoming)`**, keyed by date; timestamps are compared as instants (different offsets of the same instant are equal):

| Case | Result | Counted as |
|---|---|---|
| date not in existing | add | added |
| incoming later, same content without timestamp | keep existing (with its older timestamp) | unchanged |
| incoming later, different content | take incoming | updated |
| incoming earlier | keep existing | unchanged |
| same instant, identical canonical JSON | keep | unchanged |
| same instant, different | the larger canonical JSON (including `updatedAt`) wins | conflict |

The result is sorted by date.

**`compareProfiles(existing, incoming)`.** Without an existing profile, the incoming one wins, with all its keys as differences. Otherwise `differences` = the top-level keys (except `updatedAt`) whose canonical JSON differs; `conflict` = differences and the same `updatedAt` instant; `incomingWins` = differences and (incoming later, or a conflict where canonical(incoming) > canonical(existing)).

**`userIdFromName(name, taken)`.**

1. Trim and split on whitespace. Each word: lowercase, `ä→ae`, `ö→oe`, `ü→ue`, `ß→ss`, NFD with U+0300–U+036F removed, each run outside `[a-z0-9]` becomes `-`, `-` trimmed; empty words dropped.
2. `base` = `first-last` with two or more words, else the single word; longer than 48 with two or more words: `<first letter of first>-last`.
3. `fit(id)` = the first 48 characters without trailing `-`; shorter than 2 characters → `user`.
4. If taken, try `n = 2, 3, …`: `fit(base cut to 48 − digits(n) − 1) + "-" + n`.

### 16.9 Excel workbook (F10)

Not part of Chronos: reading the workbook is specified in §6 of the *chronos-migrator* specification. Chronos only reads the resulting files (§16.6, F1, F11).

### 16.10 CSV details

- Quoting: a field containing the separator, `"`, CR or LF is quoted, with `"` doubled.
- Header exactly `Date`, `Weekday`, `Code`, `In1`, `Out1` … `InN`, `OutN`, `Worked`, `WorkedDecimal`, `Target`, `Overtime`, `OvertimeDecimal`, `Note`.
- Times via `formatHhMm` (a check-out at 24:00 is `24:00`); missing pairs and an open check-out are empty; days without a record have an empty code, `0:00` and `0.0`.
- The text starts with U+FEFF; every row, including the last, ends with CRLF.

## 17. Reconstruction reference: user interface

### 17.1 Design tokens and typography

No web fonts (CSP); `font-synthesis: none`. Body font: "Segoe UI Variable Text", "Segoe UI", ui-sans-serif, system-ui, -apple-system, sans-serif. Brand font (wordmark, setup brand): "Segoe UI Variable Display", "Segoe UI Semibold", "Segoe UI", ui-sans-serif, system-ui, sans-serif. Mono (version pill, file list, account details): "Cascadia Code", Consolas, monospace.

| Token | Value | Use |
|---|---|---|
| `--accent` | `#335799` | links, focus border, chart line, checkbox accent, running arc |
| `--accent-strong` | `#29457a` | text of default and icon buttons; hover of filled items |
| `--accent-fill` | `#4f6ca6` | filled items with white text (primary buttons, check button, current tile, current setup step, skip link) |
| `--accent-soft` | `#c4d6f6` | default button border, light lines, planned chart values |
| `--accent-wash` | `#e3ecfb` | hover background |
| `--accent-selected-bg` | `#d9e5fa` | active rail item, selected option, running clock ring |
| `--focus-ring` | `#2f6bf0` | focus outline (≥ 3:1) |
| `--heading` | `#3a62b0` | eyebrows, legends |
| `--page-bg` | `#e9eff9` | page background |
| `--border` | `#d8e1f0` | surface borders |
| `--divider` | `#e3ecec` | row lines and dividers |
| `--control-border` | `#cdd8ea` | input borders, idle clock ring |
| `--table-head` | `#f7f9fe` | table headers, read-only inputs, dialog footer |
| `--navy-deep`, `--navy`, `--navy-blue` | `#091824`, `#18344a`, `#12355e` | top bar gradient |
| `--sky`, `--sky-blue` | `#9cbcff`, `#2f6bf0` | top bar accents |
| `--topbar-text-muted`, `--topbar-line` | `#b8c7dc`, `#ffffff26` | top bar text and hairlines |
| `--ink` | `#102b32` | strong values, names |
| `--text` | `#17212b` | body text |
| `--text-label` | `#425a61` | field labels |
| `--text-secondary` | `#52656c` | secondary text |
| `--text-muted` | `#566b70` | muted text (≥ 4.5:1 on the page and row tints) |
| `--ok`, `--ok-ink` | `#22a861`, `#146c3e` | success, vacation |
| `--danger`, `--danger-ink`, `--danger-bg` | `#b42318`, `#8a1f12`, `#fde8e6` | errors, removing, negative numbers |
| `--warn-ink`, `--warn-bg`, `--warn-line` | `#5c3d00`, `#fff6e0`, `#e0b252` | warnings |
| `--workspace-header-height` | `76px` | top bar height |
| `--sticky-top` | header height (phones: + 2.75rem) | offset of sticky table headers |
| `--rail-width` | `212px` (861–1199 px: `64px`) | navigation rail |

Sizes: body copy `.8125rem`, small text `.75rem`, micro labels `.6875rem`; h1 1.25rem/600, h2 1rem/600, h3 .875rem/700, h4 .8125rem; transitions `.15s`; pills radius `999px`; every figure uses tabular numbers. *Reduced motion* sets all transitions and animations to none. *Micro-label style* (eyebrow, legend, inline legend summary): `--heading`, .6875rem/800, letter-spacing .08em, uppercase.

**Surface** (fieldset, panel, card, table scroller, grid wrapper, check card): white, `1px solid --border`, radius 8px, shadow `0 2px 8px #102b3208`.

### 17.2 Controls

| Element | Style |
|---|---|
| Input, select | height 2.25rem, padding `0 .625rem`, `1px --control-border`, radius 8px, white, .8125rem; hover border `--accent-soft`; focus outline `2px --focus-ring` and border `--accent`; read-only: `--text-secondary` on `--table-head`; `aria-invalid`: border `--danger` on `--danger-bg`; number and short inputs 5.5rem, wide inputs 22rem |
| Checkbox, radio | 1rem, `accent-color: --accent` |
| File input | only the browser's button is shown (the file name text has `font-size: 0`), styled as a default button; its label text comes from the browser language |
| Field | inline column, gap .3rem, margin `0 1rem .75rem 0`; label .75rem/700 `--text-label`; hint .75rem `--text-muted`; form row wraps with gap `.5rem 1rem`, bottom-aligned |
| Button | inline-flex, gap .5rem, height 2.25rem, padding `0 .875rem`, `1px --accent-soft`, radius 8px, white, `--accent-strong`, .8125rem/700; hover border `--accent` on `--accent-wash`; active `translateY(1px)`; focus outline `2px --focus-ring`, offset 2px; disabled opacity .5 |
| Primary button | `--accent-fill` background and border, white text; hover `--accent-strong` (one primary action per area; red only for removing) |
| Large button | height 2.75rem, padding `0 1.25rem`, .9375rem, icon 1.125rem |
| Icon button | 1.875rem square, padding .375rem, no border, radius 6px, `--accent-strong`; hover `--accent-wash`; danger variant `--danger` with hover `--danger-bg`; disabled `--text-muted` at opacity .3 |

### 17.3 Shell layout and breakpoints

**Top bar** (sticky, min-height 76px, padding `.75rem 2rem`, white text): background `radial-gradient(1200px 300px at 85% -40%, #2f6bf055, transparent 60%)` over `linear-gradient(120deg, #091824, #18344a 55%, #12355e)`, shadow `0 2px 12px #09182440`, a 3px bottom line `linear-gradient(90deg, --sky, --sky-blue 40%, transparent)`. On the right 60 %, a decorative timeline SVG (`viewBox 0 0 600 100`, `xMaxYMid slice`, `--sky` at opacity .2): baseline y = 72 from x 20 to 580; 15 ticks every 40 px, every third long (y 56–78), the others short (y 62–72); three bars at y 34, height 12, rx 6, opacity .55 (x 100–230, 270–400, 440–540) with r 5 dots at both ends.

- Brand link (to *Report times*, aria "Chronos, go to Report times"): app icon 2.625rem (radius 11px, glow), wordmark "CHRONOS" (brand font 1.5rem/600, letter-spacing .14em; `--sky` on hover), subtitle "Working-time logger" (.78rem, muted).
- Version pill `v1.0.0` (title "Chronos version"): height 1.875rem, radius 999px, `#ffffff10` with a `--topbar-line` ring, mono .72rem.
- Account button (height 3.25rem, radius 16px, `#ffffff12`): avatar (2.5rem, radius 12px, `linear-gradient(135deg, #2f6bf0, #143345)`, initials of the first and last word or the first two letters, "?" if empty), greeting ("Good morning" before 12:00, "Good afternoon" before 18:00, else "Good evening") above the name (or the user ID), chevron down (rotates when open). The account panel opens below it (width 18.125rem, radius 14px, white): avatar, name and user ID; then "Data folder" with the folder label, or "Storage" with "Fallback mode, saved as downloads".

**Shell grid:** rail | content. The rail is sticky below the top bar, white with a right border, padding `14px 10px`. Group labels in micro style (`--text-muted`) followed by a hairline; items: min-height 38px, padding `8px 10px`, radius 8px, `--text-secondary` .8125rem/600, icon 1.125rem; hover `--accent-wash`; active `--accent-selected-bg` with `--accent-strong` text and `aria-current="page"`.

| Group | Items (icon) |
|---|---|
| Time | Report times (`today`), Year (`year`), Overview (`overview`) |
| Manage | Profile (`profile`), Settings (`settings`) |

**Content:** notices and page share a max width of 112.5rem, centred; notices padding `1rem 2rem 0` (hidden when empty), page padding `1.5rem 2rem 2.5rem`. A skip link "Skip to content" (`--accent-fill`, white) appears on focus and focuses the content.

| Media query | Change |
|---|---|
| 861–1199 px | rail 64 px with icons only (labels visually hidden), group labels become separators |
| ≤ 900 px | greeting and name in the account button hidden |
| ≤ 860 px | phone layout: version pill hidden; a row with a "Menu" button below the top bar; the rail becomes a 212 px drawer below it with a backdrop (`#102b3233`), closed by a link or the backdrop; page padding .75rem; the setup shows only the current step label |
| ≤ 620 px | brand subtitle hidden |
| ≤ 1699 px | inline legend in *Report times* below the card content (horizontal divider) |
| ≤ 1419 px | Year balance chart below the matrix and vacation card |
| ≤ 979 px | Year vacation card below the matrix |
| ≤ 739 px | figures in *Report times* below the buttons |
| print | top bar, rail, notices, toasts, row actions and legends hidden |

### 17.4 Components

**Page head.** Eyebrow (micro style), title row with an optional previous arrow, h1, an optional next arrow (icon buttons with aria-label and title; disabled arrows are `span[role=link][aria-disabled=true]` titled "<label>: outside the navigation range"), and a description (.8125rem, max 75ch). The title reserves the width of its widest text ("Week 88", "8888"), so the arrows don't move. A title with a menu is a borderless button with a chevron down that opens a popover (light dismiss) with a 3-column grid of tiles (4.5rem, radius 6px; hover `--accent-wash`; the current tile `--accent-fill` with white text and `aria-current="page"`).

| View | Eyebrow | Title | Description | Arrows |
|---|---|---|---|---|
| Report times | Report times | Week `<ISO week>` | `<date Monday>` – `<date Sunday>` | Previous week / Next week |
| Year | Year | `<YYYY>` with a year menu | Days per reporting type, vacation, overtime balance and working time per month. | Previous year / Next year |
| Overview | All years | Overview | Overtime includes the opening balance of its year and is not carried over into the next year. Vacation is carried over. | – |
| Profile | Master data | Profile | Name, working hours, vacation rules and employment periods. A change is saved when you leave its field and recalculates all views. | – |
| Settings | Manage | Settings | Local settings, data folder, export and import. | – |

**Panels and cards.** Panel: surface with an h2 strip (padding `.875rem 1rem`, .9375rem, bottom divider), tables inside full-bleed. Card: surface, padding `1rem 1.25rem 1.25rem`, its h2 a strip like the panel's, paragraphs .8125rem secondary.

**Data table.** Separate borders, `1px --border`, radius 8px; cells padding `.625rem .8125rem` with a `--divider` bottom line; header `--table-head`, `--text-muted`, .6875rem/700, uppercase; body `th` 600; row hover `color-mix(in srgb, #fff 96%, --ink)`; links `--ink`/700 (hover `--accent`, underlined); compact variant padding `.375rem .625rem`; number columns right-aligned, centre columns centred; units in headers weight 400, not uppercase; differing rows `--warn-bg`.

**Overview table.** Two header rows: Year (spanning both) | "Working time (hh:mm)": Target, Worked, Overtime | "Vacation (days)": Entitlement, Carryover, Booked, Days left. Row 1 `--table-head`, row 2 `color-mix(--table-head 50%, #fff)`, both `--text-label`, group titles centred, units muted. Cell lines `--accent-soft`; structure lines `2px solid --divider` under the group titles, after the Year column and between the groups. Key cells (Overtime, Days left): `color-mix(--accent-wash 50%, #fff)`, `--ink`/700, negative `--danger`. Years link to their Year view; missing vacation values show "–".

**Day grid.** Full width, collapsed borders; cells padding `.25rem .375rem` with a `--divider` line; header padding `.5rem .375rem`, the Date header indented .75rem like the dates; Code and In/Out headers and cells centred, numbers right-aligned, Date and Note left. Two header rows (bottom-aligned): every column spans both except the figures, whose centred group titles (Target, Worked, Overtime) stand over the unit columns `hh:mm` and `hh.h` (units not uppercase, weight 400); a 1px solid `--control-border` line runs before each figure pair and after the last, a dotted one (2px dashes) between `hh:mm` and `hh.h`, through header and body. Inputs: height 1.875rem, radius 6px; time 4.25rem centred; code 3.25rem, 700, lowercase, centred; note fills the spare width (min 12rem). Number cells `--ink`/600, `hh.h` cells muted `--text-secondary`/400 (`hh:mm` stays prominent), negative `--danger` in both. Row background = the category tint; hover darkens it slightly; the date cell has a 4px left stripe in the category colour, the weekday `--ink`/700. Today: stripe `--accent`, date `--accent-strong`/600, `aria-current="date"`. Not employed: every cell hatched `repeating-linear-gradient(135deg, transparent 0 6px, rgb(16 43 50 / .07) 6px 8px)`, date italic. Warning row tint `#fcefc7`, error row `--danger-bg`. Issue row below the day (the day row loses its bottom line): status .75rem (warning `--warn-ink`, error `--danger-ink`/600). Row actions: `plus`, `minus`, `clear` (danger). The header (both rows) is sticky at `--sticky-top` if the grid fits the page width; otherwise the grid scrolls sideways and the header is moved along with the page. Hint under the grid (.75rem muted): "Type times like 715 (= 7:15) or 7 (= 7:00); “.” is now. Arrow keys or Tab move between cells, Enter confirms and moves right, Esc discards the input."

**Categories and code badges.**

| Category | Stripe `--cat` | Tint `--cat-bg` | Text `--cat-ink` | Line `--cat-line` |
|---|---|---|---|---|
| vacation | `#22a861` | `#effaf3` | `#146c3e` | `#bfe6cf` |
| sickness | `#d98a1c` | `#fff6e8` | `#6e4200` | `#f1d3a4` |
| education | `#2f6bf0` | `#eef4ff` | `#0b3a9c` | `#c4d6f6` |
| work | – | `#fff` | `#102b32` | – |
| day off (and non-working days) | `#9aa9b8` | `#f3f5f9` | `#475766` | `#cdd8ea` |

A code badge is a pill 2rem wide, .75rem/800, with the code as text in the category colours and a 1px inset ring; `w` ring `#9aabb0`; `c` text `#4b2a9a` on `#f4f0ff`, ring `#d9ccf5`; `p` a dashed `1px #9aa9b8` outline instead of the ring.

**Code list.** One shared popover listbox ("Reporting types"), width 24rem, max height 22rem, radius 8px, shadow `0 12px 32px #0f2a5a33`, placed 4 px below the input (or above if it doesn't fit) and 8 px from the window edges; options show the badge, the bold label and the help (.72rem muted); hover `--accent-wash`, selected `--accent-selected-bg`; empty: "No matching reporting type". Inside a modal dialog it moves into the dialog.

**Legend and code matrix.** Columns: hidden "Reporting type", "Full day", "½ + ½ Workday", "½ + ½ Vacation" (each 7.25rem); rows w, c, p, v, s, e (`s` named "Sick leave"); cells hold the badges (`vw`, `sw`, `sv`, `ew`, `ev`). The legend (*Reporting types*, a collapsible box) shows each row's help and omits `c`; the Year matrix shows counts (badge and number, or "–"; vacation codes on `#effaf3`) and includes `c`. Header .75rem/600 muted; body `th` 600 left-aligned with the help in .75rem muted; rows separated by `--divider`. Inline legend in *Report times*: no box, left divider, row headers 23rem wide.

**Notices and toasts.** Notice: padding `.625rem .875rem`, radius 6px, a 4px left border, .8125rem/1.45.

| Tone | Border / left border | Background | Text |
|---|---|---|---|
| info | `#c4d6f6` / `#335799` | `#fff` | `#0b2a6b` |
| warning | `#e0b252` | `#fff6e0` | `#5c3d00` |
| error | `#f3c3bb` / `#b42318` | `#fff0ed` | `#8a1f12` |
| success | `#bfe6cf` / `#22a861` | `#e9f7ef` | `#14532d` |

Toasts float in a stack at the bottom right (1.5rem, max width `min(28rem, 100vw − 3rem)`), each a notice with the text, an optional list and a dismiss icon button (aria "Dismiss"), shadow `0 8px 24px #102b3226`; errors have `role=alert`, others `role=status`; a toast with a key replaces the earlier one with that key.

**Dialog.** Width `min(40rem, 100vw − 2rem)`, radius 8px, shadow `0 30px 80px #0b1d3a55`, backdrop `#0b1d3a88`; head (eyebrow, h2 1.125rem, close icon button aria "Close"), body padding 1rem, footer on `--table-head` with right-aligned actions.

**Check card.** Surface, padding `1.25rem 1.5rem`, flex-wrap, gap `1.5rem 2rem`.

- Clock ring 9.5rem (aria-hidden): idle `radial-gradient(circle, #fff 62%, transparent 63%)` over `--control-border`; running over `--accent-selected-bg` with an arc `conic-gradient(transparent 0 50%, --accent)` masked to the ring, rotating once every 3 s (still with reduced motion). Value 1.5rem/600 `H:MM` or `H:MM:SS`; label in micro style: "worked today" / "running" (`--accent-strong`).
- Body: status ("Not checked in." / "Checked in since HH:MM", .9375rem); check button 11rem × 3.25rem, radius 12px, `--accent-fill`, 1.0625rem/700, icon `checkIn`/`checkOut` with "Check in"/"Check out"; a visually hidden alert announcing check-in/out errors (shown in today's row); below a divider "Several days at once?" with the button `range` "Set a date range…" (full width, 2.5rem, radius 10px).
- Figures (`dl`): label left, value right (1.125rem/600, negative `--danger`, warning `--warn-ink`), behind a left divider. Rows: "Overtime today" (current week), "Overtime this week", "Overtime balance `<Y>` (YTD)" (current week) or "Overtime balance `<Y>`" with the small line "year to `<short Sunday>`", "Vacation balance `<Y>`" ("N.N days", or "–" with "no employment period").
- Other weeks: `section[aria-label="Week figures"]` with the figures and the link `today` "Go to current week".

**Year panels.** *Summary `<Y>`* panel: optional notices ("No employment period for `<Y>`. It is added with the first entry, or in the profile.", "The vacation balance is negative."), then three parts side by side (wrapping, see §17.3):

1. the code matrix;
2. the vacation card (`aria-label="Vacation"`, behind a left divider): header "Vacation"; rows "Entitlement", "Carryover" (`+ x` or `− x`), "Booked" (`− x`), indented "taken" and "planned" (.75rem muted), total "Days left" (.9375rem/700, `--warn-ink` when negative); rows 2.3rem high; Booked, taken and planned form one green band (`#effaf3`, inner lines `#d7f0e0`, radius .75rem);
3. the balance card "Overtime balance": a line chart (min height 11rem). Y labels ±H:MM on whole-hour ticks, the step being the first of 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000 h giving at most five intervals, always including 0 (its own line in `--text-muted`); grid lines `--divider`; points = opening balance and the end of each month; line `--accent` 2px, months after today `--accent-soft`; dots .4375rem; the latest month up to today (or the last month) labelled with its value (.75rem/700, above the dot, below if needed, left of it near the right edge); month initials under the points; a hidden list "`<Month>`: ±H:MM[ (planned)]"; notes "Starts with the opening balance of ±H:MM." and "Light line: planned entries only." when they apply.

*Working time* panel: the months table (fixed layout) with the header toggle "All months" (`chevronsRight`, title "Expand all months" / "Collapse all months"), "Target", "Worked", "Overtime"; one row per month (a toggle with `chevronRight` rotating 90° when expanded, for months in the navigation range; otherwise the plain name, indented to line up); an expanded month shows its day grid in a row on `--table-head`; the footer "Year" with the totals on `--table-head`.

**Setup screen.** Box max 48rem, margin `2.5rem auto`, padding `2rem 2.25rem`, radius 12px, shadow `0 18px 40px #0f2a5a1f`. Hero: icon 4.5rem (radius 18px), eyebrow "Welcome" (only with the stepper), brand "Chronos" (1.75rem/600), tagline "Working-time logger". Stepper (`ol[aria-label="Setup steps"]`): numbered 1.75rem circles joined by 2px lines; done steps `--accent-strong` with a light mark and a hidden " (done)"; the current step `--ink`/800 with a filled `--accent-fill` mark and `aria-current="step"`. Choices are large buttons (bold title, secondary text, `chevronRight` in `--accent`). The summary is a two-column `dl`. Navigation: "Back" (`chevronLeft`) left, the primary action right, above a divider. Each screen focuses its first input, else its primary button, else its first button.

**Settings blocks.** File list: radius 8px, `--ink` background, text `#d6e3fb`, mono .78rem, no bullets. Import summary .8125rem.

### 17.5 Icons

Lucide-style SVG, `viewBox 0 0 24 24`, no fill, `stroke: currentColor`, stroke width 2, round caps and joins, 1rem, `aria-hidden`.

| Name | Shape | Used for |
|---|---|---|
| `today` | clock | Report times, Go to current week |
| `year` | bar chart | Year |
| `overview` | table grid | Overview |
| `profile` | person | Profile |
| `settings` | horizontal sliders | Settings |
| `chevronLeft`, `chevronRight` | chevrons | arrows, Back/Next, choices, month toggles |
| `chevronsRight` | double chevron | All months |
| `chevronDown` | chevron down | title menu, account button |
| `plus`, `minus` | plus, minus | pairs, list rows |
| `clear` | X | clear day, remove row, close, dismiss |
| `checkIn`, `checkOut` | log-in, log-out | check button |
| `range` | calendar with arrow | Set a date range… |
| `menu` | three lines | phone menu |
| `download` | download | Export CSV, Download changed files |
| `folder` | folder | Select Chronos folder |

**App icon** (`assets/chronos-icon.svg`, 256 × 256): rounded square (rx 52) with a gradient `#18344A` → `#091824`; a stopwatch in the accent gradient `#9CBCFF` → `#2F6BF0`: crown (rect 32 × 20 at 112, 30, rx 7), side button (round-capped 14 px stroke from 186, 60 to 200, 74), ring (circle r 82 at 128, 140, stroke 16); face circle r 62 `#143345`; a wedge from 12 to about 4 o'clock in `#2F6BF0` at opacity .55; hands in `#9CBCFF` (stroke 12, round caps; one up to y 94, one towards 158, 158); centre dot r 10.

### 17.6 Routes

| Hash | Result |
|---|---|
| `#/report` | current week |
| `#/report/YYYY-MM-DD` | the week of that date; the current week is normalised to `#/report`; an invalid date gives the current week |
| `#/year`, `#/year/YYYY` | that year (default: current), all months collapsed |
| `#/year/YYYY/MM` | that year with month MM expanded (only if the month is in the navigation range and the year wasn't clamped) |
| `#/month/YYYY-MM` | as `#/year/YYYY/MM` (old address) |
| `#/overview`, `#/profile`, `#/settings` | those views |
| anything else (`#/today`, empty, unknown) | current week |

Weeks are clamped to the first and last week touching the navigation range, years to its years; the resolved address is written back with `history.replaceState`. A week arrow steps 7 days (onto the current week it links to `#/report`). If a view has unsaved changes, changing the address asks "Discard the unsaved changes of this page?" and restores the old address on cancel. A view whose construction fails shows an error notice.

### 17.7 Screens and texts

**Setup screens** (steps: "Data folder", "Start", then "Profile" and "Review" or "Files"; without "Data folder" in fallback mode):

| Screen | Title (h1) | Content |
|---|---|---|
| Welcome | Select the Chronos folder | "Select the folder that contains chronos.html. Chronos keeps its data next to it in the subfolder “chronos-data” and creates it if needed." Optional notice. Primary large button (`folder`) "Select Chronos folder". Cancelling the picker does nothing. |
| Welcome notices | – | Warning "The data folder “<label>” wasn't found; it may have been moved, renamed or deleted. Select the folder in which chronos.html is saved now." · warning "“<name>” doesn't contain chronos.html. Select the folder in which chronos.html is saved." · warning "“<name>” contains a folder “chronos-data” without the marker file chronos.json. Chronos doesn't use it automatically, so it never writes into an unrelated folder. Rename that folder and select “<name>” again." · error with the creation or picker message. |
| Resume (no stepper) | Welcome, `<name>`! / Welcome! | "Your browser asks once per session whether Chronos may use your data folder “<label>”." Primary large button "Open Chronos". If access is refused: warning "Chronos can’t open your data without access to the folder. Click “Open Chronos” and allow it." No answer within 3 s: "The data folder doesn’t respond." → Welcome with the not-found notice. |
| Start (no users) | Create your profile | "How do you want to start?" and the choices |
| Start (users exist) | Open or create a profile | h2 "Open an existing profile" with one button per user ID; h2 "Or create a new profile" and the choices. A stored user ID found in the folder opens directly. |
| Start (fallback) | Load or create a profile | Warning with the reason ("This browser has no access to local folders (File System Access API)." or "Folder access is blocked in this browser.") and "Fallback mode: changes are saved as downloads. Copy them into your data folder."; h2 "Load your data" with the file button (aria "Your data files"); one user opens directly, several show "Several users found. Open:" with buttons; too large: "<name>: the file is larger than 10 MB" (several joined with "; "); h2 "Or create a new profile" and the choices. |
| Profile (3a) | Your profile | Fields "Name"; "Birth date" (hint "Your age decides the vacation days."); "Daily target (HH:MM)" (default `08:24`, hint "E.g. 08:24 for 42 hours a week. Different hours per day are entered in Profile."); fieldset "Working days" with Mon … Sun (Mon–Fri ticked); "Employment level (%)" (100, hint "100 for full time; it scales the vacation days."); fieldset "Vacation days per year at 100 %" with three fixed rows "From age [n] days [n]" (0/25, 40/28, 50/30). Errors as a list: "Enter your name." · "Enter your birth date." · "Enter the daily target as HH:MM, e.g. 08:24." · "Select at least one working day." · "Enter the employment level as 1–100 %." |
| Files (3b) | Your Chronos files | "Select profile.json and the YYYY.jsonl files, e.g. made by chronos-migrator from your Time Logger v2.5 workbook. Nothing is saved before you confirm." File button (aria "Chronos files", `.json,.jsonl`, several files). After reading: success (warning if files are rejected) "Profile “<userId>” (<name or no name>)." and the import summary. Errors: "Select profile.json together with the YYYY.jsonl files." · the parse errors of the profile · "This folder already has the profile “<userId>”. Open it and import the files in Settings, “Import and merge”." Back, then primary "Create profile" (only after a reading without rejected files). |
| Review (empty) | Check your profile | "Nothing has been saved yet. Go back to change anything." Summary: Name, User ID, Birth date, Working hours (e.g. "Mon–Fri 8:24 (100 %)"), Vacation days ("25 from age 0, 28 from age 40, 30 from age 50"). Primary "Create profile". |
| Errors | Chronos couldn’t start / Your profile couldn’t be opened | Error notice; the second with the button "Start again" (reloads). |

Start choices: "Load Chronos files" – "Takes profile.json and the YYYY.jsonl files, e.g. made by chronos-migrator from a Time Logger v2.5 workbook. You check them before they are saved." (not in fallback mode); "Start with an empty profile" – "Enter your name, birth date, daily target and vacation days." Buttons that start an action ("Open Chronos", user buttons, "Create profile", "Merge and delete") are disabled while it runs; the setup opens Chronos only once.

**Shell notices** (above the page, they stay):

| Tone | Text | When |
|---|---|---|
| warning | Fallback mode: changes are saved as downloads. Copy them into your data folder. — then "Unsaved changes in <names>. " with the primary button "Download changed files", or "All changes downloaded." | fallback mode |
| error | YYYY.jsonl couldn't be read completely. It is not overwritten; changes in YYYY can't be saved until the file is fixed. — with up to 10 problems | an unreadable year file at start |
| warning | OneDrive conflict copy found: <name>. — the import summary and the primary button "Merge and delete" if nothing is rejected, otherwise "It can’t be merged."; merging plans again like *Apply import*; afterwards success "<name> merged and deleted." with the summary, or error "OneDrive conflict copy found: <name>." with the message | a conflict copy at start |

**Report times.** Order: the missing check-out notice (current week), the card, "The vacation balance is negative." (warning, when it applies), the day grid, the hint. Missing check-out notice (warning, per date): "Check-out missing on <date>. The open check-in counts 0, and check-in is blocked until it is entered." with "Check-out time " and an input (size 9, placeholder "e.g. 1709", aria "Check-out time on <date>"), the button "Save check-out" (Enter also saves) and errors "Enter the check-out time." or the parser message. A blocked *Check in* focuses that input.

**Day grid texts.** Headers "Date", "Code", "In n", "Out n", hidden "Add or remove a pair", group titles "Target", "Worked", "Overtime" with the units "hh:mm" and "hh.h" each, "Note", hidden "Actions". The date cell is "Fri, 20.11.2026" with hidden ", today" / ", outside the employment period". Input labels "Code, <date>", "In n, <date>", "Out n, <date>", "Note, <date>". `+`: aria "Add a pair, <date>", title "Add a check-in/out pair" or "Fill the empty check-in/out pair first". `−`: aria "Remove the last pair, <date>", title "Remove the last check-in/out pair", "At least 2 pairs are shown" or "Pair N has times on some days". Clear: title "Clear the day", aria "Clear <date>", confirmation "Clear <date>? Code, times and note are removed." Worked and overtime values (both units) are shown only if the day has a target or worked time (a public holiday `p` without times looks like a weekend), the target only if > 0. Errors of the grid itself: "“<text>” isn't a reporting type. Pick one from the list." and "Enter check-in N first." The compensation offer: "Was this a day off to reduce overtime? " with the button "Yes" (aria "Yes, <date> was a day off to reduce overtime"). The code input is a combobox (size 3, max 2 characters) titled with the code's label.

**Date range dialog.** Eyebrow "Report times", title "Set a date range"; "From", "To" (min: the later of the navigation start and the first daily target; max: the end of the navigation range), "Code" (default `v`); "plural(N, working day) in the range. Non-working days are skipped."; conflicts: "These days already have times or a different code. Select the ones to overwrite; the others are skipped." with checkboxes "<date> (code x, has times)" (kept while the range changes); messages "Pick a reporting type from the list." and "Enter a valid range (from ≤ to) between <short min> and <short max>."; buttons "Cancel" and primary "Apply"; success toast "plural(N, day) set to “<code>”."

**Profile form.** One fieldset per section (legend). Lists are compact tables with a remove button per row (danger `clear`, title "Remove", aria "Remove row n") and "Add" (`plus`) below; inputs are labelled "<column>, row n"; non-text columns centred.

| Section | Fields or columns | Add | Hint |
|---|---|---|---|
| Person | User ID (read-only), Name, Birth date | – | – |
| Working hours | Valid from, Mon … Sun (time text, size 5), Week (calculated), Employment % | as F7 | "Hours per weekday, empty on days off; the row valid on a date applies. 100 % is full time: the level scales the vacation entitlement, and vacation on a shorter day counts in proportion to its hours." |
| Vacation entitlement | From age, Days per year | as F7 | "Days for full time (100 %). Chronos scales them by the employment level of the working hours." |
| Additional vacation | Year (4 digits), Days, Remark (wide) | current year, 1 day | – |
| Employment period per year | Year, First workday, Last workday | the year after the larger of last year and the largest year, full year | – |
| Opening balance | checkbox "Balances from before Chronos"; when ticked: As of (default 1 January of this year), "Overtime (HH:MM, may be negative)" (00:00), Vacation days (0) | – | – |

Errors are only marked on the fields; the toast "Profile not saved: correct the marked fields." lists "<Section>[, row n]: <message>" with the field names replaced by their labels (displayName → Name, birthDate → Birth date, schedule → Working hours, validFrom → Valid from, percentage → Employment %, vacationEntitlement → Vacation entitlement, fromAge → From age, employmentStart → First workday, employmentEnd → Last workday, openingBalance → Opening balance, asOf → As of, vacationDays → Vacation days), capitalised. After a save, days with entries outside the employment period give the warning toast "plural(N, day) with entries lie outside the employment period and don’t count: <short, …>" (at most 10 dates, only when the list changes).

**Settings cards** (in this order):

| Card | Content |
|---|---|
| Local settings | "Stored in this browser only; not part of the data files. Saved when you change a value." "CSV separator" ("Semicolon (;)", "Comma (,)"), "CSV decimal separator" ("Point (9.2)", "Comma (9,2)"), "Warn above hours per day" (number 1–24, step 0.5). Toasts: "Settings saved.", "Setting not saved: the warning threshold must be 1–24 hours.", "Setting not saved: <message>". |
| Data folder and sharing | "Data folder: <label> · user <userId>"; hint "The data always lies next to chronos.html. The browser shows Chronos only the folder names, not the full path. To move Chronos, move the whole folder; at the next start Chronos asks you to select it again."; "To pass your data on or back it up, send these files from chronos-data/<userId>/ (or the whole folder zipped):" with the file list ("No files yet." if empty); hint "OneDrive: set the Chronos folder to “Always keep on this device”, so the files are available offline. OneDrive version history serves as the backup." In fallback mode instead: "Fallback mode: changes are saved as downloads.", "To pass your data on, send profile.json and the YYYY.jsonl files of user “<userId>”.", the list and "Download changed files" (`download`). |
| CSV export | "From", "To" (default the current month), buttons "This month", "This year" (they fill the dates), primary "Export CSV" (`download`). Error toast "Not exported: enter a valid period (from ≤ to)." |
| Import and merge | "Import profile.json and YYYY.jsonl files, e.g. from a second machine, a backup or chronos-migrator (Time Logger v2.5). Newer days win; importing the same files again changes nothing." File button (aria "Data files to import"); the summary; primary "Apply import" or "Nothing to change."; afterwards success "Import applied." with the new summary (if the files changed nothing by then, the summary with "Nothing to change."). Too large files are listed as rejected. |

File buttons have no visible label and are cleared after reading, so the same file can be read again; if files are picked again while reading, only the last pick is shown. The file list is refreshed when the set of years with data changes.

**Import summary.** "<a> added, <u> updated, <n> unchanged, <c> in conflict, plural(r, file) rejected." Profile: "The imported profile is newer and replaces yours." · "The imported profile has the same time stamp as yours and wins the tie and replaces yours." · "Profile: yours is newer and is kept." · "Profile: yours has the same time stamp and wins the tie and is kept." · "Profile: identical, nothing to change." Differences table "Field", "Yours", "Imported" (Name, Birth date, Working hours, Vacation entitlement, Additional vacation, Employment periods, Opening balance; empty values "–" or "none"). Per year: "<Y> (<files>): a added, u updated, n unchanged", with conflicts ", conflicts (same time stamp, different content; the larger content wins): <short, …>". Rejected: error "Rejected files:" with "<name>: <reason>".

**Toasts** (bottom right; info and success vanish after 6 s):

| Tone | Text | When |
|---|---|---|
| info | Undone: `<date>` / Undone: N days / Undone: profile change / Undone: settings change (and "Redone: …"); Nothing to undo. / Nothing to redo.; Undone: the change that couldn’t be saved | Ctrl+Z, Ctrl+Y |
| error | Saving failed: `<message>` · Saving the settings failed: `<message>` | a failed write |
| info | Changes made in another window or on another machine were taken over (`<files>`). | sync |
| info | Still checked in at midnight: `<date>` ends at 24:00, today continues from 0:00. | midnight split |
| error | YYYY.jsonl couldn't be read, so changes in YYYY can't be saved. | check-in/out on a day of an unreadable year file |
| error, warning, success | the profile, settings, export and date range toasts above | – |

### 17.8 Keyboard and interaction

| Area | Behaviour |
|---|---|
| Undo keys | Ctrl or Meta with Z (undo) or Y / Shift+Z (redo), without Alt. Ctrl+Z first asks the view to discard a refused profile draft (then the "couldn’t be saved" toast). A textarea, an input without `data-field`, or an input whose value differs from its committed value uses the browser's undo. Day grid inputs, Profile inputs (`data-field="profile"`) and the warning hours field (`data-field="settings"`) carry their committed value. |
| Select on focus | text, number, search, tel and url inputs of the day grid and the Profile form select their content on focus, also on a mouse click. |
| Day grid | A field is committed on leaving if its value changed or it holds rejected text; typing protects it from refreshes. Esc restores the committed value. Picking a code with the keyboard saves at once. `+` focuses the first In of the new pair, `−` the last remaining Out, "Yes" the code; a rebuild keeps the focus on the same day and field, and keeps typed but uncommitted values, held times and rejected input with their errors (the focusout of the removed field doesn't commit). |
| Code list | Opens on typing, Enter or a click (toggles); closes on blur, scroll, resize and Esc (Esc doesn't close a surrounding dialog). Enter or Tab takes the highlighted entry; an exact match is highlighted, else the first match. |
| Profile | Typing marks the form changed; leaving a field, a checkbox, Add, Remove or Enter saves (Enter never submits). Leaving the working hours or vacation section sorts it (only that list is rebuilt). The minute refresh doesn't rebuild the form while it is saving or differs from the saved profile; after an undo or an external change the focus returns to the same field. |
| Date range dialog | Modal, focus in "From"; Cancel and Close always close; Apply and Enter in a field validate first; Esc closes unless the code list is open. |
| Account panel | The button toggles it; a click outside or Esc closes it (Esc returns the focus to the button). |
| Phone drawer | "Menu" toggles it; a rail link or the backdrop closes it. |
| Closing the window | The active field is committed first; the browser asks if writes are pending, the view has unsaved changes or fallback files aren't downloaded. |

### 17.9 Timers

| Period | Action |
|---|---|
| 1 s | *Report times* (current week): live counter while checked in; a new date re-renders the view, a new week re-routes |
| 5 s | midnight check (split if less than 5 min since the last check, F4) |
| 60 s | refresh of the account greeting and the view; sync while visible |
| 6 s | info and success toasts disappear |
| 3 s | timeout of the folder permission and user listing on a later start |
