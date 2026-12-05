# Chronos

Working-time logger that replaces the Excel workbook *Time Logger v2.5*. One static HTML file, runs offline in Microsoft Edge, stores its data as plain text files in a local (OneDrive) folder. See [specification.md](specification.md).

## Use

1. Copy `dist/chronos.html` into a folder, e.g. `OneDrive/Chronos/`.
2. Open it in Edge and click **Select Chronos folder**, then pick the folder that contains `chronos.html`. Chronos creates `chronos-data/` (with the marker file `chronos.json`) next to it.
3. Create your profile, or load the files that [chronos-migrator](../chronos-migrator) made from your Excel workbook (**Load Chronos files**).

Replace `chronos.html` to update; the data in `chronos-data/<userId>/` is not touched. If the browser blocks folder access, Chronos switches to fallback mode: load the files with a file picker, save changes with **Download changed files**.

## Develop

Needs Node.js 22.12 or later (LTS). Packages come from the public npm registry; to use a mirror instead, configure it in a local `.npmrc` (not committed).

| Command | Purpose |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Vite dev server (no CSP; the policy is added to the build only) |
| `npm test` | Unit tests (Vitest, time zone fixed to Europe/Zurich for the DST case) |
| `npm run coverage` | Tests with the N7 coverage thresholds |
| `npm run test:gui` | Builds, then runs the GUI tests in `tests/gui` against `dist/chronos.html` (Playwright, installed Edge; `CHRONOS_GUI_CHANNEL=chromium` for Playwright's own browser) |
| `npm run lint` | ESLint with type-checked TypeScript rules; HTML strings (`innerHTML` and the like) are refused |
| `npm run typecheck` | `tsc` for everything, then for `src` alone without Node types |
| `npm run build` | Type check + `dist/chronos.html` (single file, ~150 KB) |

The project structure is described in §4.3 of the specification. `src/main.ts` only starts the setup (`src/ui/setup.ts`); the UI is plain DOM (Q7) and text is always rendered as text nodes, never as HTML. GUI tests in `tests/gui` run on a fixed clock (Fri 20.11.2026 09:30, Europe/Zurich) with an in-memory data folder, and fail on page errors, network requests and CSP violations.

The look is a plain, self-made design system: design tokens, navy top bar, navigation rail (icons only below 1200 px, drawer on phones), callouts and dialogs. Web fonts are left out because the CSP allows none. The app icon is [assets/chronos-icon.svg](assets/chronos-icon.svg); the build embeds it once, as the favicon, and the top bar reuses it.

## Implementation notes

The behaviour is specified in [specification.md](specification.md) (version 1.0 matches the implementation; §16 and §17 describe the build in enough detail to rebuild it). Details beyond it:

- **Day grid**: a time cell is saved when it is left. Entering *In* alone saves an open interval; on a past day it's flagged "check-out missing" and blocks check-in until the check-out is entered (F4). An *Out* without *In* is kept in the row with an error and not saved.
- **Navigation**: a new user can't go back before the current month until a past month has entries (F6). Earlier months are filled by loading the files of chronos-migrator or by an import.
- **Excel workbook**: Chronos has no Excel import; the separate tool chronos-migrator turns a *Time Logger v2.5* workbook into Chronos files (F10). Its assumptions about the workbook are documented there.
- Not in v1: ZIP export (Q5), public holiday calendars (Q4).
