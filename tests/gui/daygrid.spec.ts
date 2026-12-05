import { dayLine, expect, remembered, test, userFiles, yearFile } from './fixtures.ts';

test.describe('day grid (F2, F3)', () => {
  test('a full month is entered by keyboard only (acceptance 2)', async ({ open, folder }) => {
    const page = await open(remembered());
    await page.goto(`${page.url().split('#')[0]}#/year/2026/11`);
    const first = page.getByLabel('In 1, Mon, 02.11.2026');
    await first.focus();
    const keyboard = page.keyboard;
    for (let date = 2; date <= 30; date += 1) {
      const weekday = new Date(2026, 10, date).getDay();
      if (weekday !== 0 && weekday !== 6) {
        for (const value of ['715', '1200', '1245', '1709']) {
          await keyboard.type(value);
          await keyboard.press('Tab');
        }
        for (let back = 0; back < 4; back += 1) await keyboard.press('Shift+Tab');
      }
      if (date < 30) await keyboard.press('ArrowDown');
    }
    await page.getByLabel('Note, Mon, 30.11.2026').focus();
    const november = page.locator('.months-table > tbody > tr', {
      has: page.getByRole('button', { name: 'November' }),
    });
    await expect(november).toContainText('176:24');
    await expect(november).toContainText('192:09');
    await expect(november).toContainText('+15:45');
    const row = page.locator('tr[data-date="2026-11-19"]');
    await expect(row.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('w');
    await expect(row).toContainText('9:09');
    await expect(row).toContainText('+0:45');
    expect((userFiles(await folder())['2026.jsonl'] as string).trim().split('\n')).toHaveLength(22);
  });

  test('rejects invalid input, Esc discards it, Enter moves right', async ({ open }) => {
    const page = await open(remembered());
    const cell = page.getByLabel('In 1, Thu, 19.11.2026');
    await cell.fill('1275');
    await cell.press('Enter');
    await expect(cell).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('tr[data-date="2026-11-19"] + tr.issue-row')).toContainText(
      'Minutes must be 00–59 (“1275”).',
    );
    await expect(cell).toBeFocused();
    await cell.press('Escape');
    await expect(cell).toHaveValue('');
    await expect(page.locator('tr[data-date="2026-11-19"] + tr.issue-row')).toBeHidden();
    await cell.fill('7');
    await cell.press('Enter');
    await expect(cell).toHaveValue('07:00');
    await expect(page.getByLabel('Out 1, Thu, 19.11.2026')).toBeFocused();
    await expect(page.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('w');
  });

  test('asks for the check-in first and shows warnings', async ({ open }) => {
    const page = await open(remembered());
    await page.getByLabel('Out 1, Wed, 18.11.2026').fill('1200');
    await page.getByLabel('Out 1, Wed, 18.11.2026').press('Tab');
    await expect(page.locator('tr[data-date="2026-11-18"] + tr.issue-row')).toContainText('Enter check-in 1 first.');
    await page.getByLabel('Code, Thu, 19.11.2026').fill('w');
    await page.getByLabel('Code, Thu, 19.11.2026').press('Tab');
    const issue = page.locator('tr[data-date="2026-11-19"] + tr.issue-row');
    await expect(issue).toContainText('Workday without times.');
    await issue.getByRole('button', { name: 'Yes, Thu, 19.11.2026 was a day off to reduce overtime' }).click();
    await expect(page.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('c');
    await expect(page.locator('tr[data-date="2026-11-19"]')).toContainText('-8:24');
  });

  test('picks a code from the list', async ({ open }) => {
    const page = await open(remembered());
    const code = page.getByLabel('Code, Mon, 16.11.2026');
    await code.click();
    await code.pressSequentially('h');
    const list = page.getByRole('listbox', { name: 'Reporting types' });
    await expect(list.getByRole('option')).toHaveCount(1);
    await expect(list).toContainText('Public holiday');
    await code.press('Enter');
    await expect(code).toHaveValue('p');
    await expect(list).toBeHidden();
    await code.fill('x');
    await code.press('Tab');
    await expect(page.locator('tr[data-date="2026-11-16"] + tr.issue-row')).toContainText(
      "“x” isn't a reporting type. Pick one from the list.",
    );
  });

  test('shows a note as plain text (acceptance 10) and clears a day', async ({ open, folder }) => {
    const page = await open(
      remembered({
        '2026.jsonl': yearFile(2026, [dayLine('2026-11-19', 'w', [['07:15', '12:00']], '<script>alert(1)</script>')]),
      }),
    );
    await expect(page.getByLabel('Note, Thu, 19.11.2026')).toHaveValue('<script>alert(1)</script>');
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toBe('Clear Thu, 19.11.2026? Code, times and note are removed.');
      void dialog.accept();
    });
    await page.getByRole('button', { name: 'Clear Thu, 19.11.2026' }).click();
    await expect(page.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('');
    await expect
      .poll(async () => userFiles(await folder())['2026.jsonl'])
      .toContain('"date":"2026-11-19","code":null,"intervals":[],"note":""');
  });

  test('adds and removes pairs', async ({ open }) => {
    const page = await open(remembered());
    const add = page.getByRole('button', { name: 'Add a pair, Thu, 19.11.2026' });
    await expect(add).toBeDisabled();
    const pairs: [string, string][] = [
      ['In 1', '7'],
      ['Out 1', '8'],
      ['In 2', '9'],
      ['Out 2', '10'],
    ];
    for (const [label, value] of pairs) {
      await page.getByLabel(`${label}, Thu, 19.11.2026`).fill(value);
      await page.getByLabel(`${label}, Thu, 19.11.2026`).press('Tab');
    }
    await add.click();
    await expect(page.getByLabel('In 3, Thu, 19.11.2026')).toBeFocused();
    await expect(page.getByRole('columnheader', { name: 'Out 3' })).toBeVisible();
    const remove = page.getByRole('button', { name: 'Remove the last pair, Thu, 19.11.2026' });
    await remove.click();
    await expect(page.getByRole('columnheader', { name: 'Out 3' })).toHaveCount(0);
    await expect(remove).toBeDisabled();
    await expect(remove).toHaveAttribute('title', 'At least 2 pairs are shown');
  });

  test('undo and redo with Ctrl+Z and Ctrl+Y', async ({ open }) => {
    const page = await open(remembered());
    const code = page.getByLabel('Code, Thu, 19.11.2026');
    await code.fill('v');
    await code.press('Escape');
    await code.fill('v');
    await page.getByLabel('Note, Thu, 19.11.2026').focus();
    await expect(code).toHaveValue('v');
    await page.keyboard.press('Control+z');
    await expect(page.locator('.transient')).toContainText('Undone: Thu, 19.11.2026');
    await expect(code).toHaveValue('');
    await page.keyboard.press('Control+y');
    await expect(page.locator('.transient')).toContainText('Redone: Thu, 19.11.2026');
    await expect(code).toHaveValue('v');
  });
});
