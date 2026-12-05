import { describe, expect, it } from 'vitest';
import { csvField, csvFileName, exportCsv, neutralizeFormula } from '../src/export/csv.ts';
import { clock, day, lookupOf, referenceProfile } from './helpers.ts';

const BOM = String.fromCharCode(0xfeff);

describe('CSV export (F9)', () => {
  const days = [
    day('2026-11-19', 'w', ['07:15-12:00', '12:45-17:09'], { note: 'Müller; "Team" day' }),
    day('2026-11-20', 'w', ['07:12-'], { note: '=SUM(A1)' }),
    day('2026-11-22', 'w', ['09:00-10:00', '10:00-11:00', '11:00-12:00', '12:00-13:00', '13:00-24:00']),
  ];

  it('writes BOM, CRLF and one row per date', () => {
    const csv = exportCsv(
      referenceProfile(),
      lookupOf(days),
      '2026-11-19',
      '2026-11-22',
      clock('2026-11-20', '09:30'),
      {
        separator: ';',
        decimalSeparator: ',',
      },
    );
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    const rows = csv.slice(1).split('\r\n');
    expect(rows[0]).toBe(
      'Date;Weekday;Code;In1;Out1;In2;Out2;In3;Out3;In4;Out4;In5;Out5;Worked;WorkedDecimal;Target;Overtime;OvertimeDecimal;Note',
    );
    expect(rows[1]).toBe(
      '2026-11-19;Thu;w;07:15;12:00;12:45;17:09;;;;;;;9:09;9,2;8:24;0:45;0,8;"Müller; ""Team"" day"',
    );
    expect(rows[2]).toBe("2026-11-20;Fri;w;07:12;;;;;;;;;;2:18;2,3;8:24;-6:06;-6,1;'=SUM(A1)");
    expect(rows[3]).toBe('2026-11-21;Sat;;;;;;;;;;;;0:00;0,0;0:00;0:00;0,0;');
    expect(rows[4]).toContain(';13:00;24:00;15:00;15,0;0:00;15:00;15,0;');
    expect(rows).toHaveLength(6);
  });

  it('has at least four pairs', () => {
    const csv = exportCsv(referenceProfile(), lookupOf([]), '2026-11-21', '2026-11-21', clock(), {
      separator: ',',
      decimalSeparator: '.',
    });
    expect(csv).toContain('In4,Out4,Worked');
    expect(csv).not.toContain('In5');
  });

  it('quotes and neutralises fields', () => {
    expect(csvField('a,b', ',')).toBe('"a,b"');
    expect(csvField('a\nb', ';')).toBe('"a\nb"');
    expect(csvField('plain', ';')).toBe('plain');
    expect(['=1', '+1', '-1', '@x', '\tx', '\rx', 'x'].map(neutralizeFormula)).toEqual([
      "'=1",
      "'+1",
      "'-1",
      "'@x",
      "'\tx",
      "'\rx",
      'x',
    ]);
    expect(csvFileName('peter-parker', '2026-11-01', '2026-11-30')).toBe(
      'chronos_peter-parker_2026-11-01_2026-11-30.csv',
    );
  });
});
