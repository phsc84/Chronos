import { readFileSync } from 'node:fs';
import { dayLine, expect, PROFILE, remembered, test, userFiles, yearFile } from './fixtures.ts';

const file = (name: string, text: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

test.describe('profile (F7)', () => {
  test('saves a field when it is left and validates the whole profile', async ({ open, folder, page }) => {
    await open(remembered());
    await page.goto(`${page.url().split('#')[0]}#/profile`);
    await expect(page.getByLabel('User ID')).toHaveValue('peter-parker');
    await page.getByLabel('Name').fill('Peter B. Parker');
    await page.getByLabel('Name').press('Tab');
    await expect
      .poll(async () => userFiles(await folder())['profile.json'])
      .toContain('"displayName": "Peter B. Parker"');
    await expect(page.locator('.account-button')).toContainText('Peter B. Parker');

    const level = page.getByLabel('Employment %, row 1');
    await level.fill('0');
    await level.press('Tab');
    const toast = page.locator('.transient .notice.error');
    await expect(toast).toContainText('Profile not saved: correct the marked fields.');
    await expect(toast).toContainText('Working hours, row 1: Employment % must be 1–100');
    await expect(level).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Control+z');
    await expect(page.locator('.transient')).toContainText('Undone: the change that couldn’t be saved');
    await expect(level).toHaveValue('100');

    await page.getByRole('group', { name: 'Working hours' }).getByRole('button', { name: 'Add' }).click();
    await expect(page.getByLabel('Valid from, row 2')).toHaveValue('2026-12-01');
    await expect(page.getByLabel('Wed, row 2')).toHaveValue('08:24');
    await page.getByLabel('Wed, row 2').fill('412');
    await page.getByLabel('Wed, row 2').press('Tab');
    await expect(page.getByLabel('Wed, row 2')).toHaveValue('04:12');
    await expect(page.locator('tr[data-index="1"] .output')).toHaveText('37:48');
    await expect.poll(async () => userFiles(await folder())['profile.json']).toContain('"04:12"');
  });
});

test.describe('exchange (F9, F11)', () => {
  test('exports CSV', async ({ open, page }) => {
    await open(
      remembered({
        '2026.jsonl': yearFile(2026, [
          dayLine(
            '2026-11-19',
            'w',
            [
              ['07:15', '12:00'],
              ['12:45', '17:09'],
            ],
            'Müller',
          ),
        ]),
      }),
    );
    await page.goto(`${page.url().split('#')[0]}#/settings`);
    await expect(page.locator('.file-list')).toContainText('2026.jsonl');
    await expect(page.locator('.file-list')).toContainText('profile.json');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csv = await download;
    expect(csv.suggestedFilename()).toBe('chronos_peter-parker_2026-11-01_2026-11-30.csv');
    const text = readFileSync(await csv.path(), 'utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('2026-11-19;Thu;w;07:15;12:00;12:45;17:09;;;;;9:09;9.2;8:24;0:45;0.8;Müller\r\n');
    await page.getByLabel('From', { exact: true }).fill('2026-12-01');
    await page.getByLabel('To', { exact: true }).fill('2026-11-01');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    await expect(page.locator('.transient')).toContainText('Not exported: enter a valid period (from ≤ to).');
  });

  test('a second import of the same files changes nothing (acceptance 8)', async ({ open, page }) => {
    await open(remembered());
    await page.goto(`${page.url().split('#')[0]}#/settings`);
    const files = [
      file(
        'profile.json',
        JSON.stringify({ ...PROFILE, displayName: 'Peter B. Parker', updatedAt: '2026-11-19T08:00:00+01:00' }),
      ),
      file(
        '2026.jsonl',
        yearFile(2026, [dayLine('2026-11-19', 'v'), dayLine('2026-11-18', 'w', [['08:00', '12:00']])]),
      ),
      file('notes.txt', 'x'),
    ];
    const input = page.getByLabel('Data files to import');
    await input.setInputFiles(files);
    const panel = page.locator('.import-summary');
    await expect(panel.locator('.summary-line')).toHaveText(
      '2 added, 0 updated, 0 unchanged, 0 in conflict, 1 file rejected.',
    );
    await expect(panel).toContainText('The imported profile is newer and replaces yours.');
    await expect(panel.getByRole('table')).toContainText('NamePeter ParkerPeter B. Parker');
    await expect(panel).toContainText('notes.txt: not a Chronos file name (profile.json or YYYY.jsonl)');
    await page.getByRole('button', { name: 'Apply import' }).click();
    await expect(page.locator('.notice.success')).toHaveText('Import applied.');
    await input.setInputFiles(files.slice(0, 2));
    await expect(panel.locator('.summary-line')).toHaveText(
      '0 added, 0 updated, 2 unchanged, 0 in conflict, 0 files rejected.',
    );
    await expect(page.getByText('Nothing to change.', { exact: true })).toBeVisible();
  });

  test('merges a OneDrive conflict copy', async ({ open, folder, page }) => {
    await open(
      remembered({
        '2026.jsonl': yearFile(2026, []),
        '2026-LAPTOP.jsonl': yearFile(2026, [dayLine('2026-11-19', 'v')]),
      }),
    );
    const notice = page.locator('.notices-wrap .notice.warning');
    await expect(notice).toContainText('OneDrive conflict copy found: 2026-LAPTOP.jsonl.');
    await notice.getByRole('button', { name: 'Merge and delete' }).click();
    await expect(page.locator('.notices-wrap .notice.success')).toContainText('2026-LAPTOP.jsonl merged and deleted.');
    await expect(page.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('v');
    expect(Object.keys(userFiles(await folder())).sort()).toEqual(['2026.jsonl', 'profile.json']);
  });

  test('stores the local settings', async ({ open, page }) => {
    await open(remembered());
    await page.goto(`${page.url().split('#')[0]}#/settings`);
    await page.getByLabel('CSV separator').selectOption(',');
    await expect(page.locator('.transient')).toContainText('Settings saved.');
    const hours = page.getByLabel('Warn above hours per day');
    await hours.fill('30');
    await hours.press('Tab');
    await expect(page.locator('.transient')).toContainText(
      'Setting not saved: the warning threshold must be 1–24 hours.',
    );
    await page.reload();
    await page.goto(`${page.url().split('#')[0]}#/settings`);
    await expect(page.getByLabel('CSV separator')).toHaveValue(',');
  });
});
