import { describe, expect, it } from 'vitest';
import {
  buildFimWhere,
  FIM_CHANGE,
  FIM_PATH,
  folderPattern,
} from '../../src/infrastructure/database/queries/fim-change.query.ts';

const range = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-08T00:00:00Z') };

describe('buildFimWhere', () => {
  it('shows the path to its index unless asked to walk the folder newest first', () => {
    const byPath = buildFimWhere({ ...range, folder: '/etc/' });
    expect(byPath.sql).toContain(`${FIM_PATH} LIKE $3`);
    expect(byPath.params[2]).toBe('/etc/%');

    const walk = buildFimWhere({ ...range, folder: '/etc/' }, null, { walkFolderByTime: true });
    expect(walk.sql).toContain(`(${FIM_PATH} || '') LIKE $3`);
  });

  it('shows the change type to its index only when asked', () => {
    expect(buildFimWhere({ ...range, change: 'deleted' }).sql).toContain(
      `(${FIM_CHANGE} || '') = $3`,
    );
    expect(
      buildFimWhere({ ...range, change: 'deleted' }, null, { useChangeIndex: true }).sql,
    ).toContain(`${FIM_CHANGE} = $3`);
  });

  it('takes LIKE wildcards in a folder literally', () => {
    expect(folderPattern('/opt/app_1%/')).toBe('/opt/app\\_1\\%/%');
    expect(folderPattern('C:\\Users\\')).toBe('C:\\\\Users\\\\%');
  });
});
