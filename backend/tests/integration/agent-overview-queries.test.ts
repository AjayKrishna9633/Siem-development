import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IScaScore } from '../../src/domain/types/agent-sca.types.ts';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { PostgresAlertRepository } from '../../src/infrastructure/database/repositories/alert.repository.ts';
import { PostgresScaScoreRepository } from '../../src/infrastructure/database/repositories/sca-score.repository.ts';
import { PostgresSecurityEventRepository } from '../../src/infrastructure/database/repositories/security-event.repository.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';

const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 29, hour, minute));

describe('agent overview queries', () => {
  beforeAll(async () => {
    await recreateDatabase();
    for (const day of ['2026-12-28', '2026-12-29']) {
      await AppDataSource.query('SELECT security_events_ensure_partition($1::date)', [day]);
    }
  });
  afterAll(closeDatabase);

  describe('open alerts by agent', () => {
    const alert = (agentId: string | null, severity: string, status: string) =>
      AppDataSource.query(
        `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
                             first_seen, last_seen, last_event_id, last_event_time, status)
         VALUES ('5712', 10, 'x', $2, $1, $1, now(), now(), 1, now(), $3)`,
        [agentId, severity, status],
      );

    it('counts each open status and neither closed one', async () => {
      for (const status of ['new', 'acknowledged', 'investigating', 'resolved', 'false_positive']) {
        await alert('001', 'high', status);
      }
      await alert('001', 'low', 'new');
      await alert('002', 'critical', 'new');
      // Raised by a rule grouped by address or user: no agent.
      await AppDataSource.query(
        `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, first_seen,
                             last_seen)
         SELECT 'rule', id, id, name, '10.0.0.1', 'high', now(), now()
           FROM detection_rules LIMIT 1`,
      );
      const counts = await new PostgresAlertRepository(AppDataSource).countOpenByAgent();
      expect(counts).toHaveLength(4);
      expect(counts).toEqual(
        expect.arrayContaining([
          { agentId: '001', severity: 'high', count: 3 },
          { agentId: '001', severity: 'low', count: 1 },
          { agentId: '002', severity: 'critical', count: 1 },
          { agentId: null, severity: 'high', count: 1 },
        ]),
      );
    });
  });

  it('counts events per agent from the given moment on, across days', async () => {
    const event = (agentId: string, time: Date, n: number) =>
      AppDataSource.query(
        `INSERT INTO security_events (event_time, alert_id, rule_id, rule_level, agent_id,
                                      agent_name, manager_name, decoder, location, event)
         VALUES ($2, $3, '5710', 5, $1, $1, 'm', 'sshd', 'l', '{}')`,
        [agentId, time, `ov.${n}`],
      );
    const since = new Date('2026-12-28T12:00:00Z');
    await event('001', new Date(since.getTime() - 1), 1);
    await event('001', since, 2);
    await event('001', at(3), 3);
    await event('002', at(4), 4);
    await event('003', new Date(since.getTime() - 60_000), 5);
    const counts = await new PostgresSecurityEventRepository(AppDataSource).countByAgent(since);
    expect(counts).toEqual(
      new Map([
        ['001', 2],
        ['002', 1],
      ]),
    );
  });

  describe('current SCA scores', () => {
    const repository = new PostgresScaScoreRepository(AppDataSource);
    const WEEK_AGO = new Date('2026-12-22T17:00:00Z');
    const score = (policyId: string, over: Partial<IScaScore> = {}): IScaScore => ({
      policyId,
      policyName: `Policy ${policyId}`,
      passed: 1,
      failed: 1,
      notApplicable: 0,
      total: 2,
      score: 50,
      lastScanAt: at(4),
      ...over,
    });
    const current = async (since: Date) =>
      (await repository.findCurrent(since, WEEK_AGO)).map((s) => [
        s.agentId,
        s.policyId,
        s.lastScanAt,
      ]);

    beforeEach(() => AppDataSource.query('DELETE FROM sca_scores'));

    it('gives every field of a score', async () => {
      const saved = score('cis', { passed: 0, failed: 0, notApplicable: 2, score: null });
      await repository.save('001', [saved], at(17));
      expect(await repository.findCurrent(at(15), WEEK_AGO)).toEqual([
        { ...saved, agentId: '001', checkedAt: at(17), scoreWeekAgo: null },
      ]);
    });

    it('leaves out an earlier scan and a policy the agent no longer has', async () => {
      await repository.save('001', [score('cis'), score('old')], at(16));
      await repository.save('001', [score('cis', { lastScanAt: at(16) }), score('new')], at(17));
      // Checked earlier than 001, and still current: each agent has its own newest time.
      await repository.save('002', [score('cis')], at(16, 30));
      expect(await current(at(15))).toEqual([
        ['001', 'cis', at(16)],
        ['001', 'new', at(4)],
        ['002', 'cis', at(4)],
      ]);
    });

    it('leaves out an agent that was last checked too long ago', async () => {
      await repository.save('001', [score('cis')], at(14, 59));
      await repository.save('002', [score('cis')], at(15));
      expect(await current(at(15))).toEqual([['002', 'cis', at(4)]]);
    });

    it("adds the same policy's score of its last scan at least a week ago", async () => {
      const minutes = (n: number) => new Date(WEEK_AGO.getTime() + n * 60_000);
      const old = (policyId: string, value: number | null, lastScanAt: Date) =>
        repository.save('001', [score(policyId, { score: value, lastScanAt })], lastScanAt);
      await old('cis', 90, minutes(-60));
      await old('cis', 70, minutes(0));
      // No score: the scan before it counts.
      await old('gap', 40, minutes(-60));
      await old('gap', null, minutes(-30));
      // Within the week.
      await old('new', 20, minutes(1));
      await repository.save('002', [score('cis', { score: 1, lastScanAt: minutes(-1) })], at(16));
      await repository.save('001', [score('cis'), score('gap'), score('new')], at(17));
      const rows = await repository.findCurrent(at(15), WEEK_AGO);
      expect(rows.map((r) => [r.agentId, r.policyId, r.score, r.scoreWeekAgo])).toEqual([
        ['001', 'cis', 50, 70],
        ['001', 'gap', 50, 40],
        ['001', 'new', 50, null],
        // Its last scan is older than a week, so nothing changed since.
        ['002', 'cis', 1, 1],
      ]);
    });
  });
});
