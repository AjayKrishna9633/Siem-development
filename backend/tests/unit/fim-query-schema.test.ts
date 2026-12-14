import { describe, expect, it } from 'vitest';
import { listFimChangesQuerySchema } from '../../src/presentation/validators/fim.schema.ts';

const KEY = 'HKEY_LOCAL_MACHINE\\System\\CurrentControlSet\\Services\\W32Time';

describe('file change path filters', () => {
  it('accepts Windows registry paths, as one entry or a folder', () => {
    expect(listFimChangesQuerySchema.parse({ path: KEY }).path).toBe(KEY);
    expect(listFimChangesQuerySchema.parse({ folder: KEY }).folder).toBe(`${KEY}\\`);
  });

  it('still refuses a path that is not a full path', () => {
    for (const path of ['etc/ssh', 'HKEY', 'HKEY_LOCAL_MACHINE', 'Services\\W32Time']) {
      expect(listFimChangesQuerySchema.safeParse({ path }).success).toBe(false);
    }
  });
});
