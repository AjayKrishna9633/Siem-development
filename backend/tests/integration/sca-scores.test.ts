import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import { SyncScaScoresUseCase } from '../../src/application/use-cases/agents/sync-sca-scores.usecase.ts';
import type { IScaScore } from '../../src/domain/types/agent-sca.types.ts';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { PostgresScaScoreRepository } from '../../src/infrastructure/database/repositories/sca-score.repository.ts';
import { closeDatabase, recreateDatabase, undoThrough } from '../helpers/database.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import { FakeAgentSca, makeScaPolicy } from '../helpers/fake-agent-sca.ts';

const SCAN_1 = new Date('2026-12-29T04:33:01Z');
const SCAN_2 = new Date('2026-12-29T16:33:01Z');
const at = (minute: number) => new Date(Date.UTC(2026, 11, 29, 17, minute));

const score = (over: Partial<IScaScore> = {}): IScaScore => ({
  policyId: 'cis_ubuntu24-04',
  policyName: 'CIS Ubuntu Linux 24.04 LTS Benchmark v1.0.0.',
  passed: 112,
  failed: 114,
  notApplicable: 53,
  total: 279,
  score: 49,
  lastScanAt: SCAN_1,
  ...over,
});

interface IRow {
  agent_id: string;
  policy_id: string;
  passed: number;
  score: number | null;
  last_scan_at: Date;
  checked_at: Date;
}
const rows = () =>
  AppDataSource.query<IRow[]>(
    `SELECT agent_id, policy_id, passed, score, last_scan_at, checked_at
       FROM sca_scores ORDER BY agent_id, policy_id, last_scan_at`,
  );
const tableExists = async () => {
  const [row] = await AppDataSource.query<{ t: string | null }[]>(
    `SELECT to_regclass('sca_scores') AS t`,
  );
  return row?.t !== null;
};

describe('SCA scores', () => {
  const repository = new PostgresScaScoreRepository(AppDataSource);

  beforeAll(recreateDatabase);
  afterAll(closeDatabase);
  beforeEach(() => AppDataSource.query('DELETE FROM sca_scores'));

  it('saves every policy of an agent with the same check time', async () => {
    const none = { policyId: 'sca_custom', passed: 0, failed: 0, score: null };
    await repository.save('006', [score(), score(none)], at(0));
    const common = { agent_id: '006', last_scan_at: SCAN_1, checked_at: at(0) };
    expect(await rows()).toEqual([
      { ...common, policy_id: 'cis_ubuntu24-04', passed: 112, score: 49 },
      { ...common, policy_id: 'sca_custom', passed: 0, score: null },
    ]);
  });

  it('refreshes a scan it already has, without adding a row', async () => {
    await repository.save('006', [score()], at(0));
    await repository.save('006', [score({ passed: 113, score: 50 })], at(15));
    expect(await rows()).toMatchObject([{ passed: 113, score: 50, checked_at: at(15) }]);
  });

  it('adds a row for a new scan and leaves the old one alone', async () => {
    await repository.save('006', [score()], at(0));
    await repository.save('006', [score({ passed: 120, lastScanAt: SCAN_2 })], at(15));
    expect(await rows()).toMatchObject([
      { passed: 112, last_scan_at: SCAN_1, checked_at: at(0) },
      { passed: 120, last_scan_at: SCAN_2, checked_at: at(15) },
    ]);
  });

  it("gives only an agent's current policies its newest check time", async () => {
    await repository.save('006', [score({ policyId: 'old_policy' })], at(0));
    await repository.save('004', [score({ policyId: 'other_agent' })], at(5));
    await repository.save('006', [score({ policyId: 'new_policy' })], at(15));
    const current = await AppDataSource.query<{ agent_id: string; policy_id: string }[]>(
      `SELECT agent_id, policy_id FROM sca_scores s
        WHERE checked_at = (SELECT max(checked_at) FROM sca_scores WHERE agent_id = s.agent_id)
        ORDER BY agent_id`,
    );
    expect(current).toEqual([
      { agent_id: '004', policy_id: 'other_agent' },
      { agent_id: '006', policy_id: 'new_policy' },
    ]);
  });

  it('saves nothing for an agent without policies', async () => {
    await repository.save('006', [], at(0));
    expect(await rows()).toEqual([]);
  });

  it.each([
    ['counts', { passed: -1 }],
    ['counts', { failed: -1 }],
    ['counts', { notApplicable: -1 }],
    ['counts', { total: -1 }],
    ['score', { score: -1 }],
    ['score', { score: 101 }],
  ])('refuses bad %s: %j, and saves none of the policies', async (check, over) => {
    const save = repository.save('006', [score(), score({ policyId: 'bad', ...over })], at(0));
    await expect(save).rejects.toThrow(`CHK_sca_scores_${check}`);
    expect(await rows()).toEqual([]);
  });

  it('keeps the history right across runs of the sync', async () => {
    const manager = new FakeAgentManager();
    manager.agents = [makeAgent({ wazuhId: '006' })];
    const sca = new FakeAgentSca();
    let now = at(0);
    const logger = { child: () => logger } as unknown as ILogger;
    const sync = new SyncScaScoresUseCase(
      manager,
      sca,
      repository,
      { now: () => now },
      { pause: async () => {}, pickStart: () => 0 },
      logger,
    );
    const run = async (minute: number, lastScanAt: Date) => {
      now = at(minute);
      // Listed twice: the table would refuse both in one statement.
      const policy = makeScaPolicy('cis', { lastScanAt: lastScanAt.toISOString() });
      sca.policies.set('006', [policy, policy]);
      return sync.execute();
    };

    expect(await run(0, SCAN_1)).toMatchObject({ agents: 1, saved: 1 });
    await run(15, SCAN_1);
    expect(await rows()).toMatchObject([{ last_scan_at: SCAN_1, checked_at: at(15) }]);
    await run(30, SCAN_2);
    expect(await rows()).toMatchObject([
      { last_scan_at: SCAN_1, checked_at: at(15) },
      { last_scan_at: SCAN_2, checked_at: at(30) },
    ]);
  });

  describe('history', () => {
    const day = (d: number, hour = 12, minute = 0) => new Date(Date.UTC(2026, 11, d, hour, minute));
    const scan = (lastScanAt: Date, value: number | null, over: Partial<IScaScore> = {}) =>
      repository.save('006', [score({ lastScanAt, score: value, ...over })], lastScanAt);
    const points = async (from: Date) =>
      (await repository.findHistory('006', 'cis_ubuntu24-04', from)).points.map((p) => [
        p.scanAt,
        p.score,
      ]);

    it('gives the last scan of each UTC day, and the last one before the range', async () => {
      await scan(day(1), 10);
      await scan(day(2), 20);
      await scan(day(10, 0, 0), 30);
      await scan(day(10, 23, 59), 31);
      await scan(day(11, 0, 0), 40);
      await scan(day(12), null);
      expect(await points(day(9))).toEqual([
        [day(2), 20],
        [day(10, 23, 59), 31],
        [day(11, 0, 0), 40],
      ]);
    });

    it('counts a scan at the very start of the range once', async () => {
      await scan(day(9), 20);
      expect(await points(day(9))).toEqual([[day(9), 20]]);
    });

    it('gives every field, when it was last seen, and nothing of others', async () => {
      await scan(day(10), 49);
      await repository.save('006', [score({ lastScanAt: day(10) })], day(11));
      await repository.save('006', [score({ policyId: 'other', lastScanAt: day(11) })], day(11));
      await repository.save('004', [score({ lastScanAt: day(11) })], day(12));
      const { passed, failed, notApplicable, total } = score();
      expect(await repository.findHistory('006', 'cis_ubuntu24-04', day(9))).toEqual({
        points: [{ scanAt: day(10), score: 49, passed, failed, notApplicable, total }],
        checkedAt: day(11),
      });
      expect(await repository.findHistory('006', 'unknown', day(9))).toEqual({
        points: [],
        checkedAt: null,
      });
    });
  });

  describe('cleanup', () => {
    it('deletes what was last seen before the cutoff, however old the scan is', async () => {
      const ancient = new Date('2020-01-01T00:00:00Z');
      await repository.save('001', [score()], new Date(at(0).getTime() - 1));
      await repository.save('002', [score()], at(0));
      // A machine that is off: an old scan that Wazuh still has.
      await repository.save('003', [score({ lastScanAt: ancient })], at(5));
      expect(await repository.deleteCheckedBefore(at(0), 10)).toBe(1);
      expect((await rows()).map((r) => r.agent_id)).toEqual(['002', '003']);
    });

    it('deletes no more than the limit at once', async () => {
      for (const id of ['001', '002', '003']) await repository.save(id, [score()], at(0));
      expect(await repository.deleteCheckedBefore(at(1), 2)).toBe(2);
      expect(await repository.deleteCheckedBefore(at(1), 2)).toBe(1);
      expect(await repository.deleteCheckedBefore(at(1), 2)).toBe(0);
    });
  });

  it('goes back and forward again', async () => {
    await undoThrough(1795909200000);
    expect(await tableExists()).toBe(false);
    await AppDataSource.runMigrations({ transaction: 'each' });
    expect(await tableExists()).toBe(true);
    await repository.save('006', [score()], at(0));
    expect(await rows()).toHaveLength(1);
  });
});
