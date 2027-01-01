import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { redactMetadata } from '../../../src/domain/policies/audit-redaction.policy.ts';
import type { AuditJson, AuditMetadata } from '../../../src/domain/types/audit.types.ts';

// The spec, written out: these words anywhere in a key, any case, except the two named fields.
const isSensitive = (key: string): boolean =>
  /password|token|secret|authorization|cookie/i.test(key) &&
  !['tokenversion', 'passwordchangedat'].includes(key.toLowerCase());

const keyArb = fc.oneof(
  fc.constantFrom('password', 'newPassword', 'apiToken', 'X-Secret', 'Authorization', 'cookie'),
  fc.constantFrom('tokenVersion', 'passwordChangedAt', 'name', 'count', 'role'),
  fc.string({ maxLength: 12 }),
);

const { json } = fc.letrec<{ json: AuditJson }>((tie) => ({
  json: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)),
    fc.array(tie('json'), { maxLength: 4 }),
    fc.dictionary(keyArb, tie('json'), { maxKeys: 5 }),
  ),
}));

// Walks the input and output together: every value under a sensitive key is gone.
const leaks = (input: AuditJson, output: AuditJson, path: string): string[] => {
  if (input === null || typeof input !== 'object') return [];
  if (output === '[TRUNCATED]') return [];
  if (Array.isArray(input)) {
    if (!Array.isArray(output)) return [`${path} is not an array`];
    return input.flatMap((item, i) => leaks(item, output[i] ?? null, `${path}[${i}]`));
  }
  if (output === null || typeof output !== 'object' || Array.isArray(output)) {
    return [`${path} is not an object`];
  }
  return Object.entries(input).flatMap(([key, value]) =>
    isSensitive(key)
      ? output[key] === '[REDACTED]'
        ? []
        : [`${path}.${key} survived`]
      : leaks(value, output[key] ?? null, `${path}.${key}`),
  );
};

describe('redactMetadata properties', () => {
  it('never lets a value under a sensitive key through, at any depth', () =>
    fc.assert(
      fc.property(fc.dictionary(keyArb, json, { maxKeys: 6 }), (metadata) => {
        const input = metadata as AuditMetadata;
        expect(leaks(input, redactMetadata(input), '$')).toEqual([]);
      }),
    ));
});
