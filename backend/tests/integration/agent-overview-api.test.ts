import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import { AgentStatus } from '../../src/domain/enums/AgentStatus.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Bound before the app is imported, so DI keeps it instead of the real Wazuh adapter.
const manager = new FakeAgentManager();
container.bind(TYPES.AgentManager).toConstantValue(manager);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { PostgresScaScoreRepository } =
  await import('../../src/infrastructure/database/repositories/sca-score.repository.ts');
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const URL = '/api/agents/overview';
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

describe('agent overview API', () => {
  let t1: ISignedInUser;
  const get = () =>
    request(app)
      .get(URL)
      .set({ Authorization: `Bearer ${t1.token}` });

  beforeAll(async () => {
    await recreateDatabase();
    const admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');

    const alert = (agentId: string, severity: string) =>
      AppDataSource.query(
        `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
                             first_seen, last_seen, last_event_id, last_event_time)
         VALUES ('5712', 10, 'x', $2, $1, $1, now(), now(), 1, now())`,
        [agentId, severity],
      );
    await alert('006', 'high');
    await alert('000', 'low');

    const event = async (time: Date, n: number) => {
      await AppDataSource.query('SELECT security_events_ensure_partition($1::date)', [
        time.toISOString().slice(0, 10),
      ]);
      await AppDataSource.query(
        `INSERT INTO security_events (event_time, alert_id, rule_id, rule_level, agent_id,
                                      agent_name, manager_name, decoder, location, event)
         VALUES ($1, $2, '5710', 5, '006', 'ubuntu-01', 'm', 'sshd', 'l', '{}')`,
        [time, `ov.${n}`],
      );
    };
    await event(minutesAgo(5), 1);
    await event(minutesAgo(23 * 60), 2);
    await event(minutesAgo(25 * 60), 3);

    const scores = new PostgresScaScoreRepository(AppDataSource);
    const result = {
      policyId: 'cis_ubuntu24-04',
      policyName: 'CIS Ubuntu',
      passed: 112,
      failed: 114,
      notApplicable: 53,
      total: 279,
      score: 49,
      lastScanAt: new Date('2026-12-29T04:33:44Z'),
    };
    await scores.save('006', [result], minutesAgo(10));
    await scores.save('003', [result], minutesAgo(130));
  });
  afterAll(closeDatabase);

  beforeEach(() => {
    manager.reset();
    manager.agents = [
      makeAgent({ wazuhId: '003', name: 'desk-01', status: AgentStatus.DISCONNECTED }),
      makeAgent({ wazuhId: '006', name: 'ubuntu-01' }),
    ];
  });

  it('gives every agent with its alerts, events and score, for one call to Wazuh', async () => {
    const res = await get().expect(200);
    expect(res.body.data).toMatchObject({
      status: { active: 1, disconnected: 1, pending: 0, neverConnected: 0 },
      openAlerts: { low: 1, medium: 0, high: 1, critical: 0 },
      otherOpenAlerts: 1,
      listFull: false,
      agents: [
        {
          wazuhId: '006',
          name: 'ubuntu-01',
          openAlerts: { low: 0, medium: 0, high: 1, critical: 0 },
          events24h: 2,
          sca: {
            score: 49,
            policies: [
              { policyId: 'cis_ubuntu24-04', failed: 114, lastScanAt: '2026-12-29T04:33:44.000Z' },
            ],
          },
        },
        // Its score was last checked more than 2 hours ago.
        { wazuhId: '003', status: 'disconnected', events24h: 0, sca: null },
      ],
    });
    expect(manager.calls.map((c) => c.method)).toEqual(['listAgents']);
  });

  it('needs a login', async () => {
    await request(app).get(URL).expect(401);
  });

  it('answers 503 when Wazuh is down', async () => {
    manager.down = true;
    await get().expect(503);
  });
});
