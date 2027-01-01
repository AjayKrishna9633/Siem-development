import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { csvCell } from '../../../src/presentation/http/audit-csv.ts';

// What a spreadsheet sees after it reads the cell: quotes removed, doubled quotes undone.
const readBack = (cell: string): string =>
  cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell;

// OWASP's list of characters that start a formula.
const FORMULA_START = ['=', '+', '-', '@', '\t', '\r'];

const valueArb = fc.oneof(
  fc.string(),
  fc
    .tuple(fc.constantFrom(...FORMULA_START, '"', ',', '\n', "'"), fc.string())
    .map(([head, rest]) => head + rest),
);

describe('csvCell properties', () => {
  it('never lets a cell start a formula', () =>
    fc.assert(
      fc.property(valueArb, (value) => {
        const shown = readBack(csvCell(value));
        expect(FORMULA_START).not.toContain(shown.charAt(0));
      }),
    ));

  it('keeps the value, with at most a leading apostrophe added', () =>
    fc.assert(
      fc.property(valueArb, (value) => {
        const shown = readBack(csvCell(value));
        expect([value, `'${value}`]).toContain(shown);
      }),
    ));

  it('quotes any cell that holds a comma, quote or line break', () =>
    fc.assert(
      fc.property(valueArb, (value) => {
        const cell = csvCell(value);
        if (/[",\r\n]/.test(value)) expect(cell.startsWith('"') && cell.endsWith('"')).toBe(true);
        else expect(cell.startsWith('"')).toBe(false);
      }),
    ));
});
