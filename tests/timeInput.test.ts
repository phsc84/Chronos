import { describe, expect, it } from 'vitest';
import { parseTimeInput } from '../src/domain/timeInput.ts';

const ok = (text: string, end = false): number | null => {
  const result = parseTimeInput(text, { end, now: new Date(2026, 10, 20, 9, 37, 42) });
  if (!result.ok) throw new Error(result.error);
  return result.minutes;
};
const error = (text: string, end = false): string => {
  const result = parseTimeInput(text, { end });
  if (result.ok) throw new Error(`accepted ${text}`);
  return result.error;
};

describe('parseTimeInput (F3)', () => {
  it.each([
    ['715', 435],
    ['0715', 435],
    ['1630', 990],
    ['7', 420],
    ['07', 420],
    ['17', 1020],
    ['0', 0],
    ['7:15', 435],
    ['07:15', 435],
    ['7.15', 435],
    ['  7:15  ', 435],
    ['2359', 1439],
  ])('%s is %i minutes', (text, minutes) => {
    expect(ok(text)).toBe(minutes);
  });

  it('empty removes the time', () => {
    expect(ok('')).toBeNull();
    expect(ok('   ')).toBeNull();
  });

  it('. and n are the current time, rounded down to the minute', () => {
    expect(ok('.')).toBe(9 * 60 + 37);
    expect(ok('N')).toBe(9 * 60 + 37);
    const result = parseTimeInput('n');
    expect(result.ok).toBe(true);
  });

  it('24:00 only for check-out', () => {
    expect(ok('24', true)).toBe(1440);
    expect(ok('2400', true)).toBe(1440);
    expect(ok('24:00', true)).toBe(1440);
    expect(error('24')).toBe('24:00 is only allowed as a check-out time.');
  });

  it('rejects invalid input with the messages of §16.3', () => {
    expect(error('1275')).toBe('Minutes must be 00–59 (“1275”).');
    expect(error('2460', true)).toBe('Minutes must be 00–59 (“2460”).');
    expect(error('25')).toBe('Hours must be 0–23 (“25”).');
    expect(error('2401', true)).toBe('Hours must be 0–23 (“2401”).');
    expect(error('7:5')).toBe("“7:5” isn't a time. Use e.g. 715, 7:15 or 7.");
    expect(error(' abc ')).toBe("“abc” isn't a time. Use e.g. 715, 7:15 or 7.");
    expect(error('12345')).toContain("isn't a time");
  });
});
