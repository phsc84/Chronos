import { dayLine, expect, remembered, test, yearFile } from './fixtures.ts';

test.describe('Report times (F4, F5, F6)', () => {
  test('checks in and out', async ({ open, page }) => {
    await open(remembered());
    const button = page.locator('.check-button');
    await expect(page.locator('.today-status')).toHaveText('Not checked in.');
    await expect(button).toHaveText('Check in');
    await button.click();
    await expect(page.locator('.today-status')).toHaveText('Checked in since 09:30');
    await expect(button).toHaveText('Check out');
    await expect(page.locator('.check-clock-label')).toHaveText('running');
    await expect(page.getByLabel('In 1, Fri, 20.11.2026')).toHaveValue('09:30');
    await page.clock.setFixedTime(new Date('2026-11-20T11:44:20+01:00'));
    await expect(page.locator('.check-clock-value')).toHaveText('2:14:20');
    await button.click();
    await expect(page.getByLabel('Out 1, Fri, 20.11.2026')).toHaveValue('11:45');
    await expect(page.locator('.check-clock-value')).toHaveText('2:15');
    await expect(page.locator('.figures')).toContainText('Overtime today-6:09');
  });

  test('blocks check-in while a check-out is missing (acceptance 4)', async ({ open, page }) => {
    await open(
      remembered({
        '2026.jsonl': yearFile(2026, [
          dayLine('2026-11-19', 'w', [
            ['07:00', '12:00'],
            ['13:00', null],
          ]),
        ]),
      }),
    );
    const notice = page.locator('.notice.warning').first();
    await expect(notice).toContainText(
      'Check-out missing on Thu, 19.11.2026. The open check-in counts 0, and check-in is blocked until it is entered.',
    );
    await expect(page.locator('.check-button')).toBeDisabled();
    await expect(page.locator('tr[data-date="2026-11-19"]')).toContainText('5:00');
    await expect(page.locator('tr[data-date="2026-11-19"] + tr.issue-row')).toContainText('Check-out missing.');
    const input = page.getByLabel('Check-out time on Thu, 19.11.2026');
    await page.getByRole('button', { name: 'Save check-out' }).click();
    await expect(notice).toContainText('Enter the check-out time.');
    await input.fill('1709');
    await input.press('Enter');
    await expect(page.getByText('Check-out missing on')).toHaveCount(0);
    await expect(page.locator('.check-button')).toBeEnabled();
    await expect(page.locator('tr[data-date="2026-11-19"]')).toContainText('9:09');
  });

  test('sets a date range (acceptance 5)', async ({ open, page }) => {
    await open(remembered({ '2026.jsonl': yearFile(2026, [dayLine('2026-12-25', 'p')]) }));
    await page.getByRole('button', { name: 'Set a date range…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Set a date range' });
    await expect(dialog.getByLabel('From')).toBeFocused();
    await expect(dialog.getByLabel('Code')).toHaveValue('v');
    await dialog.getByLabel('From').fill('2026-12-21');
    await dialog.getByLabel('To').fill('2026-12-31');
    await expect(dialog).toContainText('9 working days in the range. Non-working days are skipped.');
    await expect(dialog.getByRole('checkbox', { name: 'Fri, 25.12.2026 (code p)' })).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.transient')).toContainText('8 days set to “v”.');
    await page.goto(`${page.url().split('#')[0]}#/report/2026-12-21`);
    await expect(page.getByLabel('Code, Fri, 25.12.2026')).toHaveValue('p');
    await expect(page.getByLabel('Code, Thu, 24.12.2026')).toHaveValue('v');
    await expect(page.locator('.figures')).toContainText('year to 27.12.2026');
  });

  test('shows the week figures and the legend', async ({ open, page }) => {
    await open(
      remembered({
        '2026.jsonl': yearFile(2026, [
          dayLine('2026-11-16', 'w', [
            ['07:15', '12:00'],
            ['12:45', '17:09'],
          ]),
          dayLine('2026-11-17', 'v'),
        ]),
      }),
    );
    const figures = page.locator('.figures');
    await expect(figures).toContainText('Overtime this week+0:45');
    await expect(figures).toContainText('Overtime balance 2026 (YTD)+0:45');
    await expect(figures).toContainText('Vacation balance 202627.0 days');
    await expect(page.locator('details.legend')).not.toHaveAttribute('open');
    await page.setViewportSize({ width: 1800, height: 1000 });
    await expect(page.locator('details.legend')).toHaveAttribute('open');
  });
});

test.describe('navigation (F6, §17.6)', () => {
  test('moves between views and weeks', async ({ open, page }) => {
    await open(remembered());
    await expect(page).toHaveURL(/#\/report$/);
    await page.getByRole('link', { name: 'Next week' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 48');
    await expect(page).toHaveURL(/#\/report\/2026-11-23$/);
    await expect(page.getByRole('region', { name: 'Week figures' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to current week' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
    await page.goto(`${page.url().split('#')[0]}#/report/2026-10-26`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 44');
    await expect(page.locator('a[aria-label="Previous week"]')).toHaveCount(0);
    await expect(page.locator('[aria-disabled="true"][aria-label="Previous week"]')).toHaveAttribute(
      'title',
      'Previous week: outside the navigation range',
    );

    await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Year' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('2026');
    await expect(page.getByRole('link', { name: 'Year', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: '2026' }).click();
    await page.getByRole('link', { name: '2027' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('2027');
    await expect(page.locator('a[aria-label="Next year"]')).toHaveCount(0);

    await page.goto(`${page.url().split('#')[0]}#/month/2026-11`);
    await expect(page).toHaveURL(/#\/year\/2026\/11$/);
    await expect(page.getByRole('button', { name: 'November' })).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'All months' }).click();
    await expect(page.getByRole('button', { name: 'December' })).toHaveAttribute('aria-expanded', 'true');

    await page.getByRole('link', { name: 'Overview' }).click();
    await expect(page.locator('.overview-table')).toContainText('2026');
    await page.getByRole('link', { name: 'Profile' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Profile');
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Settings');
    await page.getByRole('link', { name: 'Chronos, go to Report times' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
  });

  test('shows the year summary', async ({ open, page }) => {
    await open(
      remembered({
        '2026.jsonl': yearFile(2026, [
          dayLine('2026-11-16', 'v'),
          dayLine('2026-12-21', 'v'),
          dayLine('2026-11-18', 'c'),
        ]),
      }),
    );
    await page.goto(`${page.url().split('#')[0]}#/year/2026`);
    const vacation = page.getByRole('region', { name: 'Vacation' });
    await expect(vacation).toContainText('Entitlement28.0');
    await expect(vacation).toContainText('Booked− 2.0');
    await expect(vacation).toContainText('taken1.0');
    await expect(vacation).toContainText('planned1.0');
    await expect(vacation).toContainText('Days left26.0');
    await expect(page.locator('.balance-card ol')).toContainText('November: -8:24');
    await expect(page.locator('.balance-card ol')).toContainText('December: -8:24 (planned)');
    await expect(page.locator('.days-panel')).toContainText('Light line: planned entries only.');
  });
});
