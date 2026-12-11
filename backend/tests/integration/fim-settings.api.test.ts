import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import { FakeAgentManager } from '../helpers/fake-agent-manager.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Bound before the app is imported, so DI keeps it instead of the real Wazuh adapter.
const manager = new FakeAgentManager();
container.bind(TYPES.AgentManager).toConstantValue(manager);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const URL = '/api/settings/file-integrity';
const FRESH = '<agent_config>\n\n  <!-- Shared agent configuration here -->\n\n</agent_config>\n';

const body = (
  expectedVersion: number,
  linux: { watch?: string[]; ignore?: string[] } = {},
  windows: { watch?: string[]; ignore?: string[] } = {},
) => ({
  expectedVersion,
  linux: { watch: linux.watch ?? [], ignore: linux.ignore ?? [] },
  windows: { watch: windows.watch ?? [], ignore: windows.ignore ?? [] },
});

// The audit log is append-only, and each test has its own admin: rows are that admin's.
const auditRowsBy = (user: ISignedInUser) =>
  AppDataSource.query<{ target_label: string; metadata: unknown }[]>(
    `SELECT target_label, metadata FROM audit_logs
      WHERE action = 'agent.fim_settings.changed' AND actor_id = $1 ORDER BY occurred_at, id`,
    [user.id],
  );

describe('file integrity settings API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;
  let t2: ISignedInUser;
  // A new administrator for each test: saves are limited to 10 a minute per admin.
  let editor: ISignedInUser;
  let editors = 0;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 'tier2@example.com', 't2_analyst');
  });

  afterAll(async () => {
    await closeDatabase();
  });

  beforeEach(async () => {
    manager.reset();
    manager.groupConfigs.set('default', FRESH);
    await AppDataSource.query(
      `UPDATE fim_settings SET version = 0, updated_by = NULL,
         extras = '{"linux":{"watch":[],"ignore":[]},"windows":{"watch":[],"ignore":[]}}'`,
    );
    editors += 1;
    editor = await addActiveUser(app, admin, `admin${editors}@example.com`, 'admin');
  });

  it('limits saves to 10 a minute per admin, since each makes agents reload', async () => {
    for (let i = 0; i < 10; i += 1) {
      await request(app)
        .put(URL)
        .set(as(editor))
        .send(body(i, { watch: [`/opt/app-${i}`] }))
        .expect(200);
    }
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(10, { watch: ['/opt/app-10'] }))
      .expect(429);
    expect(res.body.message).toMatch(/reload their configuration/);
  });

  it("shows SIEMple's defaults read-only next to the empty lists", async () => {
    const res = await request(app).get(URL).set(as(editor)).expect(200);
    const data = res.body.data;
    expect(data.version).toBe(0);
    expect(data.extras).toEqual({
      linux: { watch: [], ignore: [] },
      windows: { watch: [], ignore: [] },
    });
    expect(data.limits).toEqual({ perList: 50, pathLength: 255 });
    expect(data.defaults.linux.watched).toContainEqual({ path: '/etc/sudoers', diffs: true });
    expect(data.defaults.linux.ignored).toContain('/etc/passwd.lock');
    expect(data.defaults.linux.noDiff).toContain('/etc/shadow');
    expect(data.defaults.windows.watched).toContainEqual({
      path: '%WINDIR%\\System32\\Tasks',
      diffs: false,
    });
    expect(data.defaults.windows.registry[0]).toMatch(/^HKEY_LOCAL_MACHINE\\/);
    expect(data.defaults.windows.ignored[0]).toMatch(/UpdateOrchestrator\\Schedule Scan$/);
  });

  it('is for administrators only (agents.manage)', async () => {
    for (const user of [t1, t2]) {
      await request(app).get(URL).set(as(user)).expect(403);
      await request(app)
        .put(URL)
        .set(as(user))
        .send(body(0, { watch: ['/opt/app'] }))
        .expect(403);
    }
    await request(app).get(URL).expect(401);
    const [row] = await AppDataSource.query<{ version: number }[]>(
      'SELECT version FROM fim_settings',
    );
    expect(row?.version).toBe(0);
  });

  it('saves, writes agent.conf at once, and audits before and after', async () => {
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(
        body(
          0,
          { watch: [' /opt/app/config/ '], ignore: ['/opt/app/config/cache'] },
          { watch: ['C:/Tools/Agent'] },
        ),
      )
      .expect(200);
    expect(res.body.data.baseline).toBe('applied');
    expect(res.body.data.settings.version).toBe(1);
    // Normalized: trimmed, no trailing separator, backslashes on Windows.
    expect(res.body.data.settings.extras).toEqual({
      linux: { watch: ['/opt/app/config'], ignore: ['/opt/app/config/cache'] },
      windows: { watch: ['C:\\Tools\\Agent'], ignore: [] },
    });

    const conf = manager.groupConfigs.get('default') ?? '';
    expect(conf).toContain('<directories whodata="yes">/opt/app/config</directories>');
    expect(conf).toContain('<ignore>/opt/app/config/cache</ignore>');
    expect(conf).toContain('<directories whodata="yes">C:\\Tools\\Agent</directories>');
    expect(conf).toContain('<!-- Shared agent configuration here -->');

    const [row] = await auditRowsBy(editor);
    expect(row).toMatchObject({ target_label: 'default' });
    expect(row?.metadata).toMatchObject({
      before: { linux: { watch: [], ignore: [] }, windows: { watch: [], ignore: [] } },
      after: {
        linux: { watch: ['/opt/app/config'], ignore: ['/opt/app/config/cache'] },
        windows: { watch: ['C:\\Tools\\Agent'], ignore: [] },
      },
      added: { linux: { watch: ['/opt/app/config'] } },
      removed: { linux: { watch: [] } },
      version: 1,
    });

    // Removing one is audited the same way.
    await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(1, { watch: ['/opt/app/config'] }))
      .expect(200);
    const rows = await auditRowsBy(editor);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.metadata).toMatchObject({
      removed: {
        linux: { ignore: ['/opt/app/config/cache'] },
        windows: { watch: ['C:\\Tools\\Agent'] },
      },
    });
    expect(manager.groupConfigs.get('default')).not.toContain('C:\\Tools\\Agent');
  });

  it('changes nothing, and audits nothing, when the lists are the same', async () => {
    await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(0, { watch: ['/opt/a'] }))
      .expect(200);
    const puts = manager.calls.filter((c) => c.method === 'putGroupConfiguration').length;
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(1, { watch: ['/opt/a/'] }))
      .expect(200);
    expect(res.body.data).toMatchObject({ baseline: null, settings: { version: 1 } });
    expect(manager.calls.filter((c) => c.method === 'putGroupConfiguration')).toHaveLength(puts);
    expect(await auditRowsBy(editor)).toHaveLength(1);
  });

  it('refuses a save based on an old version, so changes are never lost unseen', async () => {
    await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(0, { watch: ['/opt/a'] }))
      .expect(200);
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(0, { watch: ['/opt/b'] }))
      .expect(409);
    expect(res.body.code).toBe('FIM_SETTINGS_CHANGED_ELSEWHERE');
    const data = (await request(app).get(URL).set(as(editor))).body.data;
    expect(data.extras.linux.watch).toEqual(['/opt/a']);
  });

  it('points at each refused entry, stores nothing and writes nothing', async () => {
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(
        body(
          0,
          { watch: ['/opt/ok', '/', '/opt/a</directories><directories>/'], ignore: ['/etc/sudo'] },
          { watch: ['C:\\'], ignore: ['%WINDIR%\\System32\\Tasks\\Evil'] },
        ),
      )
      .expect(400);
    const fields = (res.body.data as { field: string; message: string }[]).map((e) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining([
        'linux.watch.1',
        'linux.watch.2',
        'linux.ignore.0',
        'windows.watch.0',
        'windows.ignore.0',
      ]),
    );
    expect(fields).not.toContain('linux.watch.0');
    expect(
      (res.body.data as { field: string; message: string }[]).find(
        (e) => e.field === 'linux.ignore.0',
      )?.message,
    ).toMatch(/would hide \/etc\/sudoers/);
    expect(manager.calls.some((c) => c.method === 'putGroupConfiguration')).toBe(false);
    expect(await auditRowsBy(editor)).toHaveLength(0);
  });

  it('refuses more than the limit, unknown fields and a missing version', async () => {
    const many = Array.from({ length: 51 }, (_, i) => `/opt/app-${i}`);
    const tooMany = await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(0, { watch: many }))
      .expect(400);
    expect(tooMany.body.data[0]).toMatchObject({
      field: 'linux.watch',
      message: 'At most 50 watched paths per system',
    });
    await request(app)
      .put(URL)
      .set(as(editor))
      .send({ ...body(0), macos: { watch: [], ignore: [] } })
      .expect(400);
    const noVersion: Partial<ReturnType<typeof body>> = body(0);
    delete noVersion.expectedVersion;
    await request(app).put(URL).set(as(editor)).send(noVersion).expect(400);
  });

  it('keeps the save when Wazuh is down, and says agent.conf will follow', async () => {
    manager.down = true;
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(0, { watch: ['/opt/app'] }))
      .expect(200);
    expect(res.body.data).toMatchObject({ baseline: 'pending', settings: { version: 1 } });
    expect(await auditRowsBy(editor)).toHaveLength(1);
  });

  it("reports SIEMple's broken markers in agent.conf without touching the file", async () => {
    const broken = `${FRESH}<!-- SIEMple baseline: start -->\n`;
    manager.groupConfigs.set('default', broken);
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(body(0, { watch: ['/opt/app'] }))
      .expect(200);
    expect(res.body.data.baseline).toBe('conflict');
    expect(manager.groupConfigs.get('default')).toBe(broken);
  });
});
