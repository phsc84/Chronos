import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadDirHandle,
  loadDirLabel,
  loadSettings,
  saveDirHandle,
  saveDirLabel,
  saveSettings,
  validateSettings,
} from '../src/storage/settings.ts';

describe('validateSettings (§11)', () => {
  it('falls back to the defaults', () => {
    expect(validateSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(
      validateSettings({
        csvSeparator: '|',
        csvDecimalSeparator: ';',
        dailyWarningHours: 25,
        userId: 'X',
        displayName: 4,
      }),
    ).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings({ dailyWarningHours: '8' }).dailyWarningHours).toBe(12);
  });

  it('keeps valid values and cuts the name to 200 characters', () => {
    expect(
      validateSettings({
        csvSeparator: ',',
        csvDecimalSeparator: ',',
        dailyWarningHours: 0.5 + 9,
        userId: 'peter-parker',
        displayName: 'x'.repeat(300),
      }),
    ).toEqual({
      csvSeparator: ',',
      csvDecimalSeparator: ',',
      dailyWarningHours: 9.5,
      userId: 'peter-parker',
      displayName: 'x'.repeat(200),
    });
    expect(validateSettings({ dailyWarningHours: 1 }).dailyWarningHours).toBe(1);
    expect(validateSettings({ dailyWarningHours: 24 }).dailyWarningHours).toBe(24);
  });
});

describe('storage without IndexedDB', () => {
  it('keeps the settings in memory', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    await saveSettings({ ...DEFAULT_SETTINGS, csvSeparator: ',', userId: 'peter-parker' });
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, csvSeparator: ',', userId: 'peter-parker' });
  });

  it('accepts only a directory handle and a string label', async () => {
    await saveDirHandle({ kind: 'file', queryPermission: () => undefined } as never);
    expect(await loadDirHandle()).toBeUndefined();
    const handle = { kind: 'directory', name: 'chronos-data', queryPermission: () => undefined };
    await saveDirHandle(handle as never);
    expect(await loadDirHandle()).toBe(handle);
    await saveDirHandle(undefined);
    expect(await loadDirHandle()).toBeUndefined();
    await saveDirLabel('…\\Chronos\\chronos-data');
    expect(await loadDirLabel()).toBe('…\\Chronos\\chronos-data');
    await saveDirLabel(42 as never);
    expect(await loadDirLabel()).toBeUndefined();
  });
});
