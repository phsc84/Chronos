import { dataFolder, dayLine, expect, PROFILE, remembered, test, userFiles, yearFile, type Tree } from './fixtures.ts';

test.describe('first start (F1)', () => {
  test('creates the data folder and an empty profile', async ({ open, folder }) => {
    const page = await open();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Select the Chronos folder');
    await expect(page.getByRole('list', { name: 'Setup steps' })).toContainText('Data folder');
    await page.getByRole('button', { name: 'Select Chronos folder' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Create your profile');
    const marker = ((await folder())['chronos-data'] as Tree)['chronos.json'] as string;
    expect(JSON.parse(marker)).toMatchObject({
      type: 'chronos-data',
      schemaVersion: 1,
      createdAt: '2026-11-20T09:30:00+01:00',
    });

    await page.getByRole('button', { name: /Start with an empty profile/ }).click();
    await expect(page.getByLabel('Name')).toBeFocused();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('alert')).toContainText('Enter your name.');
    await expect(page.getByRole('alert')).toContainText('Enter your birth date.');
    await page.getByLabel('Name').fill('Anna Maria Müller');
    await page.getByLabel('Birth date').fill('1980-01-01');
    await page.getByRole('checkbox', { name: 'Fri' }).uncheck();
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Check your profile');
    const summary = page.locator('dl.setup-summary');
    await expect(summary).toContainText('anna-mueller');
    await expect(summary).toContainText('Mon–Thu 8:24 (100 %)');
    await expect(summary).toContainText('25 from age 0, 28 from age 40, 30 from age 50');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByLabel('Name')).toHaveValue('Anna Maria Müller');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Create profile' }).click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
    await expect(page.locator('.status-pill')).toHaveText('v1.0.0');
    await expect(page.locator('.account-button')).toContainText('Good morning');
    const profile = JSON.parse(
      (((await folder())['chronos-data'] as Tree)['anna-mueller'] as Tree)['profile.json'] as string,
    ) as typeof PROFILE;
    expect(profile).toMatchObject({
      userId: 'anna-mueller',
      displayName: 'Anna Maria Müller',
      years: [{ year: 2026 }],
    });
    expect(profile.schedule[0]?.days).toEqual(['08:24', '08:24', '08:24', '08:24', null, null, null]);
  });

  test('refuses a folder without chronos.html and an unmarked chronos-data', async ({ open }) => {
    const page = await open({ tree: { 'notes.txt': 'x' } });
    await page.getByRole('button', { name: 'Select Chronos folder' }).click();
    await expect(page.locator('.notice.warning')).toHaveText(
      "“Chronos” doesn't contain chronos.html. Select the folder in which chronos.html is saved.",
    );
    await page.evaluate(() =>
      localStorage.setItem('chronos-test-fs', JSON.stringify({ 'chronos.html': '', 'chronos-data': { 'x.txt': '' } })),
    );
    await page.getByRole('button', { name: 'Select Chronos folder' }).click();
    await expect(page.locator('.notice.warning')).toContainText(
      'contains a folder “chronos-data” without the marker file chronos.json',
    );
  });

  test('opens an existing profile of the folder', async ({ open }) => {
    const page = await open({ tree: dataFolder() });
    await page.getByRole('button', { name: 'Select Chronos folder' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Open or create a profile');
    await page.getByRole('button', { name: 'peter-parker' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
  });

  test('loads the files of chronos-migrator (acceptance 6)', async ({ open, folder }) => {
    const page = await open();
    await page.getByRole('button', { name: 'Select Chronos folder' }).click();
    await page.getByRole('button', { name: /Load Chronos files/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Your Chronos files');
    const create = page.getByRole('button', { name: 'Create profile' });
    await expect(create).toBeDisabled();
    const input = page.getByLabel('Chronos files');
    const profile = {
      name: 'profile.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(PROFILE)),
    };
    const year = (text: string) => ({ name: '2026.jsonl', mimeType: 'application/json', buffer: Buffer.from(text) });

    await input.setInputFiles([year(yearFile(2026, []))]);
    await expect(page.getByRole('alert')).toContainText('Select profile.json together with the YYYY.jsonl files.');

    await input.setInputFiles([profile, year(yearFile(2026, [dayLine('2026-11-19', 'w', [['08:00', '07:00']])]))]);
    await expect(page.locator('.notice.warning').first()).toHaveText('Profile “peter-parker” (Peter Parker).');
    await expect(page.locator('.import-summary')).toContainText('2026-11-19: Check-out must be after check-in.');
    await expect(create).toBeDisabled();

    await input.setInputFiles([
      profile,
      year(yearFile(2026, [dayLine('2026-11-19', 'w', [['07:15', '12:00']]), dayLine('2026-11-18', 'v')])),
    ]);
    await expect(page.locator('.notice.success')).toHaveText('Profile “peter-parker” (Peter Parker).');
    await expect(page.locator('.summary-line')).toHaveText(
      '2 added, 0 updated, 0 unchanged, 0 in conflict, 0 files rejected.',
    );
    await create.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
    await expect(page.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('w');
    expect(userFiles(await folder())['2026.jsonl']).toContain('"date":"2026-11-18"');
  });

  test('fallback mode without folder access (acceptance 11)', async ({ open }) => {
    const page = await open({ noPicker: true });
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Load or create a profile');
    await expect(page.locator('.notice.warning')).toContainText(
      'This browser has no access to local folders (File System Access API).',
    );
    await expect(page.locator('.notice.warning')).toContainText(
      'Fallback mode: changes are saved as downloads. Copy them into your data folder.',
    );
    await page.getByLabel('Your data files').setInputFiles([
      { name: 'profile.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(PROFILE)) },
      { name: '2026.jsonl', mimeType: 'application/json', buffer: Buffer.from(yearFile(2026, [])) },
    ]);
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
    await expect(page.locator('.notices-wrap')).toContainText('All changes downloaded.');
    await page.getByLabel('Code, Thu, 19.11.2026').fill('v');
    await page.getByLabel('Note, Thu, 19.11.2026').focus();
    await expect(page.locator('.notices-wrap')).toContainText('Unsaved changes in 2026.jsonl.');
    const download = page.waitForEvent('download');
    await page.locator('.notices-wrap').getByRole('button', { name: 'Download changed files' }).click();
    expect((await download).suggestedFilename()).toBe('2026.jsonl');
    await expect(page.locator('.notices-wrap')).toContainText('All changes downloaded.');
  });
});

test.describe('later start (§8.2)', () => {
  test('asks for the folder once per session and opens the last user', async ({ open }) => {
    const page = await open({ ...remembered(), permission: 'prompt' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Welcome, Peter Parker!');
    await expect(page.locator('main')).toContainText(
      'whether Chronos may use your data folder “…\\Chronos\\chronos-data”.',
    );
    await page.getByRole('button', { name: 'Open Chronos' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Week 47');
    await page.locator('#account-button').click();
    await expect(page.locator('#account-panel')).toContainText('…\\Chronos\\chronos-data');
  });

  test('opens directly with permission, and keeps the data after a reload', async ({ open, folder }) => {
    const page = await open(remembered({ '2026.jsonl': yearFile(2026, [dayLine('2026-11-19', 'v')]) }));
    await expect(page.getByLabel('Code, Thu, 19.11.2026')).toHaveValue('v');
    await page.getByLabel('Code, Wed, 18.11.2026').fill('c');
    await page.getByLabel('Note, Wed, 18.11.2026').focus();
    await expect.poll(async () => userFiles(await folder())['2026.jsonl']).toContain('"date":"2026-11-18"');
    await page.reload();
    await expect(page.getByLabel('Code, Wed, 18.11.2026')).toHaveValue('c');
  });

  test('explains a moved folder', async ({ open }) => {
    const options = remembered();
    const page = await open({ ...options, remembered: { ...options.remembered, folder: 'gone' } });
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Select the Chronos folder');
    await expect(page.locator('.notice.warning')).toContainText(
      "The data folder “…\\Chronos\\chronos-data” wasn't found",
    );
  });

  test('rejects a file of a newer schema and never overwrites it (acceptance 9)', async ({ open, folder }) => {
    const newer = '{"type":"header","schemaVersion":2,"userId":"peter-parker","year":2026}\n';
    const page = await open(remembered({ '2026.jsonl': newer }));
    await expect(page.locator('.notices-wrap .notice.error')).toContainText(
      "2026.jsonl couldn't be read completely. It is not overwritten; changes in 2026 can't be saved until the file is fixed.",
    );
    await expect(page.locator('.notices-wrap .notice.error')).toContainText(
      'schemaVersion 2 is newer than this version of Chronos supports (1).',
    );
    await page.getByLabel('Code, Thu, 19.11.2026').fill('v');
    await page.getByLabel('Note, Thu, 19.11.2026').focus();
    await expect(page.locator('tr[data-date="2026-11-19"] + tr.issue-row')).toContainText(
      "2026.jsonl couldn't be read, so changes in 2026 can't be saved.",
    );
    expect(userFiles(await folder())['2026.jsonl']).toBe(newer);
  });
});
