import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import type {
  IAgentRemovedNotice,
  ISecurityMailer,
} from '../../src/application/interfaces/services/security-mailer.interface.ts';
import { AgentStatus } from '../../src/domain/enums/AgentStatus.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Keeps the removal notices instead of sending them; `delivered` plays the email server.
class FakeSecurityMailer implements ISecurityMailer {
  removed: IAgentRemovedNotice[] = [];
  delivered = true;
  fail = false;

  reset(): void {
    this.removed = [];
    this.delivered = true;
    this.fail = false;
  }

  async sendVerificationCode(): Promise<void> {}
  async notifyPasswordChanged(): Promise<void> {}
  async notifyEmailChanged(): Promise<void> {}
  async notifyAgentRemoved(input: IAgentRemovedNotice): Promise<boolean> {
    if (this.fail) throw new Error('SMTP exploded');
    this.removed.push(input);
    return this.delivered;
  }
}

// Bound before the app is imported, so DI keeps these instead of Wazuh and the real mailer.
const manager = new FakeAgentManager();
const mailer = new FakeSecurityMailer();
container.bind(TYPES.AgentManager).toConstantValue(manager);
container.bind(TYPES.SecurityMailer).toConstantValue(mailer);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

const count = async (sql: string): Promise<number> => {
  const [row] = await AppDataSource.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${sql}`);
  return row?.n ?? 0;
};

// audit_logs is append-only, so each test reads only the entries written since it began.
let since = new Date(0);
const removalAudits = () =>
  AppDataSource.query<
    {
      target_id: string;
      target_label: string;
      actor_id: string;
      category: string;
      metadata: Record<string, unknown>;
    }[]
  >(
    `SELECT target_id, target_label, actor_id, category, metadata FROM audit_logs
      WHERE action = 'agent.removed' AND occurred_at >= $1 ORDER BY occurred_at`,
    [since],
  );

// A link install: the pending row (now connected) and its used link.
const seedLinkInstall = async (wazuhId: string, name: string): Promise<void> => {
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO pending_agents (name, group_name, os, wazuh_agent_id, agent_version,
       agent_key_ciphertext, agent_key_iv, agent_key_auth_tag, key_version, status)
     VALUES ($1, 'default', 'linux-deb', $2, '4.14.10', 'a', 'b', 'c', 1, 'connected')
     RETURNING id`,
    [name, wazuhId],
  );
  await AppDataSource.query(
    `INSERT INTO enrollment_tokens (pending_agent_id, token_hash, expires_at, used_at)
     VALUES ($1, $2, now() + interval '1 day', now())`,
    [row?.id, wazuhId.padStart(64, 'f')],
  );
};

const seedAgentRow = (wazuhId: string, name: string) =>
  AppDataSource.query(`INSERT INTO agents (wazuh_id, name, status) VALUES ($1, $2, 'active')`, [
    wazuhId,
    name,
  ]);

const seedEvent = async (wazuhId: string, name: string) => {
  await AppDataSource.query(
    `SELECT security_events_ensure_partition((now() AT TIME ZONE 'UTC')::date)`,
  );
  await AppDataSource.query(
    `INSERT INTO security_events
       (event_time, alert_id, rule_id, rule_level, agent_id, agent_name, manager_name, decoder,
        location, event)
     VALUES (now(), $1, '550', 7, $2, $3, 'wazuh-manager', 'syscheck', 'syscheck', '{}')`,
    [`removal.${wazuhId}`, wazuhId, name],
  );
};

describe('removing an agent (DELETE /api/agents/:id)', () => {
  let admin: ISignedInUser;
  let admin2: ISignedInUser;
  let t1: ISignedInUser;
  let t2: ISignedInUser;

  const remove = (user: ISignedInUser, id: string) =>
    request(app).delete(`/api/agents/${id}`).set(as(user));

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    admin2 = await addActiveUser(app, admin, 'admin2@example.com', 'admin');
    t1 = await addActiveUser(app, admin, 't1@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 't2@example.com', 't2_analyst');
  });
  afterAll(closeDatabase);

  beforeEach(async () => {
    manager.reset();
    mailer.reset();
    await AppDataSource.query('DELETE FROM pending_agents');
    await AppDataSource.query('DELETE FROM agents');
    await AppDataSource.query('DELETE FROM security_events');
    const [clock] = await AppDataSource.query<{ now: Date }[]>('SELECT clock_timestamp() AS now');
    since = clock?.now ?? new Date();
    manager.agents = [
      makeAgent({ wazuhId: '001', name: 'web-01' }),
      makeAgent({
        wazuhId: '002',
        name: 'db-01',
        ip: '10.0.0.7',
        status: AgentStatus.DISCONNECTED,
        osName: 'Ubuntu',
        osPlatform: 'ubuntu',
        osVersion: '24.04',
      }),
    ];
  });

  describe('access', () => {
    it('requires sign-in', async () => {
      await request(app).delete('/api/agents/001').expect(401);
      expect(manager.calls).toEqual([]);
    });

    it.each(['t1', 't2'])('refuses %s (agents.manage is admin-only)', async (who) => {
      const res = await remove(who === 't1' ? t1 : t2, '001').expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(manager.calls).toEqual([]);
      expect(await removalAudits()).toEqual([]);
    });
  });

  it('removes a link-installed agent from Wazuh and its link, keeping its history', async () => {
    await seedLinkInstall('002', 'db-01');
    await seedAgentRow('002', 'db-01');
    await seedEvent('002', 'db-01');

    const res = await remove(admin, '002').expect(200);
    expect(res.body.message).toBe('Agent removed');
    expect(res.body.data).toEqual({
      wazuhId: '002',
      name: 'db-01',
      installedWithLink: true,
      notified: 2,
    });
    expect(manager.calls).toEqual([
      { method: 'getAgentsById', wazuhIds: ['002'] },
      { method: 'removeAgent', wazuhId: '002' },
    ]);

    // The link and its stored key go; the agent row stays, marked removed; events stay.
    expect(await count('pending_agents')).toBe(0);
    expect(await count('enrollment_tokens')).toBe(0);
    const [row] = await AppDataSource.query<{ removed_at: Date | null }[]>(
      `SELECT removed_at FROM agents WHERE wazuh_id = '002'`,
    );
    expect(row?.removed_at).toBeInstanceOf(Date);
    expect(await count(`security_events WHERE agent_id = '002'`)).toBe(1);

    const [entry] = await removalAudits();
    expect(entry).toMatchObject({
      target_id: '002',
      target_label: 'db-01',
      actor_id: admin.id,
      category: 'agent',
      metadata: {
        name: 'db-01',
        ip: '10.0.0.7',
        status: 'disconnected',
        osName: 'Ubuntu',
        osPlatform: 'ubuntu',
        osVersion: '24.04',
        version: 'v4.14.10',
        groups: ['default'],
        installedWithLink: true,
      },
    });

    // Every active admin hears about it, including the one who did it.
    expect(mailer.removed.map((n) => n.to).sort()).toEqual([
      'admin2@example.com',
      'admin@example.com',
    ]);
    expect(mailer.removed[0]).toMatchObject({
      removedBy: expect.stringContaining('admin@example.com'),
      agent: { wazuhId: '002', name: 'db-01', ip: '10.0.0.7', os: 'Ubuntu 24.04' },
      mayReturn: false,
    });
  });

  it('says an agent installed with the command may come back', async () => {
    const res = await remove(admin2, '001').expect(200);
    expect(res.body.data).toMatchObject({ installedWithLink: false, notified: 2 });
    expect(mailer.removed.every((n) => n.mayReturn)).toBe(true);
    const [entry] = await removalAudits();
    expect(entry).toMatchObject({ actor_id: admin2.id, metadata: { installedWithLink: false } });
  });

  it('answers 404 for an agent Wazuh does not have, without removing anything', async () => {
    const res = await remove(admin, '042').expect(404);
    expect(res.body.code).toBe('AGENT_NOT_FOUND');
    expect(manager.calls.map((c) => c.method)).toEqual(['getAgentsById']);
    expect(await removalAudits()).toEqual([]);
    expect(mailer.removed).toEqual([]);
  });

  it('refuses agent 000, the manager itself, without asking Wazuh', async () => {
    const res = await remove(admin, '000').expect(400);
    expect(res.body.code).toBe('AGENT_IS_MANAGER');
    expect(manager.calls).toEqual([]);
  });

  it('answers 400 for an id that is not an agent id', async () => {
    await remove(admin, 'abc').expect(400);
    expect(manager.calls).toEqual([]);
  });

  it('answers 503 when Wazuh is down, and changes nothing', async () => {
    await seedLinkInstall('002', 'db-01');
    manager.down = true;
    const res = await remove(admin, '002').expect(503);
    expect(res.body.code).toBe('AGENT_MANAGER_UNAVAILABLE');
    expect(await count('pending_agents')).toBe(1);
    expect(await removalAudits()).toEqual([]);
    expect(mailer.removed).toEqual([]);
  });

  it('rolls everything back when Wazuh fails to remove the agent', async () => {
    await seedLinkInstall('002', 'db-01');
    await seedAgentRow('002', 'db-01');
    manager.failRemove = true;
    await remove(admin, '002').expect(503);
    expect(await count('pending_agents')).toBe(1);
    expect(await count('enrollment_tokens')).toBe(1);
    expect(await count('agents WHERE removed_at IS NOT NULL')).toBe(0);
    expect(await removalAudits()).toEqual([]);
    expect(mailer.removed).toEqual([]);
  });

  it('still removes the agent when email is not set up or fails', async () => {
    mailer.delivered = false;
    const quiet = await remove(admin, '001').expect(200);
    expect(quiet.body.data.notified).toBe(0);

    mailer.fail = true;
    const failing = await remove(admin, '002').expect(200);
    expect(failing.body.data.notified).toBe(0);
    expect(await removalAudits()).toHaveLength(2);
  });

  it('shows on the detail page whether the agent was installed with a link', async () => {
    await seedLinkInstall('002', 'db-01');
    const linked = await request(app).get('/api/agents/002').set(as(t1)).expect(200);
    expect(linked.body.data.installedWithLink).toBe(true);
    const command = await request(app).get('/api/agents/001').set(as(t1)).expect(200);
    expect(command.body.data.installedWithLink).toBe(false);
  });

  it('limits each admin to 10 removals a minute', async () => {
    // Its own admin, so the budget is untouched by the tests above.
    const busy = await addActiveUser(app, admin, 'busy@example.com', 'admin');
    for (let i = 0; i < 10; i++) await remove(busy, '042').expect(404);
    const res = await remove(busy, '042').expect(429);
    expect(res.body.message).toMatch(/Too many agent removals/);
  });
});
