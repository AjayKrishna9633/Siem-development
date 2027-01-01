import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseAlertLine } from '../../../src/ingest/alert-parser.ts';

const template = JSON.parse(
  readFileSync(new URL('../../fixtures/wazuh-alerts/linux.jsonl', import.meta.url), 'utf8')
    .split('\n')
    .find((l) => l.includes('"id":"5712"')) ?? '{}',
) as Record<string, unknown>;

// Any UTF-16 unit, so NUL and lone surrogates turn up often.
const unitArb = fc.oneof(
  fc.constantFrom('\0', '\ud800', '\udbff', '\udc00', '\udfff', '\u{1F600}', '"', '\\'),
  fc.integer({ min: 0, max: 0xffff }).map((n) => String.fromCharCode(n)),
);
const nastyStringArb = fc.string({ unit: unitArb, maxLength: 16 });

const nastyJsonArb = fc.letrec<{ json: unknown }>((tie) => ({
  json: fc.oneof(
    { depthSize: 'small' },
    nastyStringArb,
    fc.integer(),
    fc.constant(null),
    fc.array(tie('json'), { maxLength: 3 }),
    fc.dictionary(nastyStringArb, tie('json'), { maxKeys: 4 }),
  ),
})).json;

// A real alert with nasty keys and values added where Wazuh puts decoded fields.
const alertLineArb = fc
  .record({
    data: fc.dictionary(nastyStringArb, nastyJsonArb, { maxKeys: 4 }),
    fullLog: nastyStringArb,
    agentName: nastyStringArb,
  })
  .map(({ data, fullLog, agentName }) =>
    JSON.stringify({
      ...template,
      data: { ...(template.data as object), ...data },
      full_log: fullLog,
      agent: { ...(template.agent as object), name: `a${agentName}` },
    }),
  );

const lineArb = fc.oneof(
  alertLineArb,
  fc.string({ unit: unitArb }),
  nastyJsonArb.map((v) => JSON.stringify(v) ?? ''),
);

// What Postgres text and jsonb refuse, found in any key or string.
const unstorable = (value: unknown, path = '$'): string[] => {
  const bad = (text: string) => /\0|\p{Surrogate}/u.test(text);
  if (typeof value === 'string') return bad(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => unstorable(v, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) =>
      bad(k) ? [`${path} key`] : unstorable(v, `${path}.${k}`),
    );
  }
  return [];
};

describe('parseAlertLine properties', () => {
  it('never throws, whatever the line holds', () =>
    fc.assert(
      fc.property(lineArb, (line) => {
        expect(() => parseAlertLine(line)).not.toThrow();
      }),
      { numRuns: 1_000 },
    ));

  it('accepts only rows Postgres can store', () =>
    fc.assert(
      fc.property(alertLineArb, (line) => {
        const result = parseAlertLine(line);
        if (!result.ok) return;
        expect(unstorable({ ...result.row, eventTime: null })).toEqual([]);
      }),
      { numRuns: 1_000 },
    ));
});
