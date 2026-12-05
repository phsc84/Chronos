import { describe, expect, it } from 'vitest';
import {
  DataFileError,
  isDataFileName,
  parseProfile,
  parseYear,
  serializeProfile,
  serializeYear,
  stripBom,
} from '../src/storage/serialization.ts';
import type { YearFile } from '../src/domain/model.ts';
import { day, referenceProfile } from './helpers.ts';

const BOM = String.fromCharCode(0xfeff);
const header = '{"type":"header","schemaVersion":1,"userId":"peter-parker","year":2026}';

function problems(text: string, expected = {}): string[] {
  try {
    parseYear(text, '2026.jsonl', expected);
  } catch (error) {
    if (error instanceof DataFileError) return error.message.replace('2026.jsonl: ', '').split('; ');
    throw error;
  }
  return [];
}

describe('year files (§6.4)', () => {
  const file: YearFile = {
    header: { type: 'header', schemaVersion: 1, userId: 'peter-parker', year: 2026 },
    days: [day('2026-11-20', 'w', ['12:45-17:09', '07:15-12:00']), day('2026-11-19', 'v', [], { custom: 1 } as never)],
  };

  it('writes the header and sorted days, one compact object per line', () => {
    const text = serializeYear(file);
    const lines = text.split('\n');
    expect(lines[0]).toBe(header);
    expect(lines[1]).toContain('"date":"2026-11-19"');
    expect(lines[1]).toContain('"custom":1');
    expect(lines[2]).toContain('"in":"2026-11-20T07:15:00+01:00"');
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('round trip reproduces identical files (M2)', () => {
    const text = serializeYear(file);
    expect(serializeYear(parseYear(text, '2026.jsonl'))).toBe(text);
  });

  it('accepts CRLF, a BOM and blank lines', () => {
    const text = `${BOM}${serializeYear(file).replaceAll('\n', '\r\n')}\r\n\r\n`;
    expect(parseYear(text, '2026.jsonl', { userId: 'peter-parker', year: 2026 }).days).toHaveLength(2);
    expect(stripBom('x')).toBe('x');
  });

  it('stops at an invalid header, collects later errors', () => {
    expect(problems('{bad')).toEqual([expect.stringMatching(/^line 1: invalid JSON/) as string]);
    expect(problems('{"type":"day"}\n{bad')).toEqual([
      'line 1: the first line must be the header ({"type":"header",…})',
    ]);
    expect(problems('')).toEqual(['the file is empty (header missing)']);
    expect(problems('{"type":"header","schemaVersion":2}')).toEqual([
      'line 1: schemaVersion 2 is newer than this version of Chronos supports (1). Update Chronos.',
    ]);
    const day1 = JSON.stringify(day('2026-11-19', 'v'));
    expect(problems([header, day1, '{bad', day1, '{"type":"day","date":"2025-01-01"}'].join('\n'))).toEqual([
      expect.stringMatching(/^line 3: invalid JSON/) as string,
      'line 4: 2026-11-19 appears twice',
      "line 5: date 2025-01-01 isn't in 2026",
      'line 5: unknown code undefined',
      'line 5: intervals must be a list',
      'line 5: updatedAt must be an ISO 8601 timestamp',
    ]);
  });

  it('checks user and year', () => {
    expect(problems(header, { userId: 'anna', year: 2025 })).toEqual([
      'line 1: belongs to user “peter-parker”, expected “anna”',
      'line 1: contains year 2026, expected 2025',
    ]);
  });
});

describe('profile.json', () => {
  it('is written with 2-space indentation and read back', () => {
    const profile = { ...referenceProfile(), unknown: { kept: true } };
    const text = serializeProfile(profile);
    expect(text.startsWith('{\n  "schemaVersion": 1,')).toBe(true);
    expect(parseProfile(BOM + text)).toEqual(profile);
  });

  it('rejects invalid profiles with all problems', () => {
    expect(() => parseProfile('{"schemaVersion":2}')).toThrow(
      'profile.json: schemaVersion 2 is newer than this version of Chronos supports (1). Update Chronos.',
    );
    expect(() => parseProfile('nope', 'profile-PC.json')).toThrow(/^profile-PC\.json: invalid JSON/);
  });
});

describe('file names', () => {
  it.each([
    ['profile.json', true],
    ['2026.jsonl', true],
    ['2026-LAPTOP.jsonl', true],
    ['profile-LAPTOP.json', true],
    ['26.jsonl', false],
    ['profile.jsonl', false],
    ['notes.txt', false],
    ['chronos.json', false],
  ])('%s', (name, accepted) => {
    expect(isDataFileName(name)).toBe(accepted);
  });
});
