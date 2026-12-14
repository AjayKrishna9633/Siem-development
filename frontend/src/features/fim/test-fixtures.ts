import type { IFimChange, IFimChangeDetail, IFimFile, IFimFileState } from './types/fim.types.ts';

let next = 1;

const state = (overrides: Partial<IFimFileState> = {}): IFimFileState => ({
  size: 8,
  permissions: 'rw-r--r--',
  uid: '0',
  user: 'root',
  gid: '0',
  group: 'root',
  md5: '8b1d86b0e7ce92efa3bc1c1b625e374f',
  sha1: 'c16b52579bc308341b3d924017bb80bf5f42ffbc',
  sha256: '000331ea9388eb77c41a3a05f3b9a5847c96e55d542d6dde2e069c32d67f5db1',
  mtime: '2026-12-08T10:03:34',
  inode: 1018698,
  ...overrides,
});

// Shaped like the API's answers for the real FIM alerts in the backend fixtures.
export const makeChange = (overrides: Partial<IFimChange> = {}): IFimChange => ({
  id: String(next++),
  time: new Date(Date.now() - 3 * 60_000).toISOString(),
  agent: { id: '001', name: 'web-01' },
  path: '/etc/ssh/sshd_config',
  valueName: null,
  change: 'modified',
  mode: 'realtime',
  changedAttributes: ['size', 'mtime', 'md5', 'sha1', 'sha256'],
  before: { size: 2048, sha256: 'aaaa1111', mtime: '2026-12-08T09:00:00', md5: 'm1', sha1: 's1' },
  after: state({ size: 3272, sha256: 'bbbb2222' }),
  diff: { kind: 'diff', text: '131a132\n> # siemple fim test\n' },
  who: null,
  rule: { id: '550', level: 7, description: 'Integrity checksum changed.', mitre: [] },
  ...overrides,
});

export const makeChangeDetail = (change: IFimChange): IFimChangeDetail => ({
  ...change,
  raw: { syscheck: { path: change.path, event: change.change } },
});

export const makeFile = (path: string, overrides: Partial<IFimFile> = {}): IFimFile => ({
  path,
  type: 'file',
  size: 170,
  permissions: 'rw-r--r--',
  uid: '0',
  user: 'root',
  gid: '0',
  group: 'root',
  md5: 'e5954f9bd28c7a852203c07a1d7f7641',
  sha1: 'efe8a01364ab161461f9539cdafb5d36a2df1845',
  sha256: '39a9743405c3f51e81c9b00c18729f3355d7252d36b3901d631fff62c3cc10b6',
  mtime: '2026-12-08T10:00:23+00:00',
  recordedAt: '2026-12-08T10:00:26+00:00',
  changes: 1,
  attributes: null,
  ...overrides,
});
