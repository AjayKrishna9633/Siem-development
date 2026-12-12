import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import { MaintainEventPartitionsUseCase } from '../../src/application/use-cases/events/maintain-event-partitions.usecase.ts';
import type {
  IEventPartition,
  IEventPartitionRepository,
} from '../../src/application/interfaces/repositories/event-partition.repository.interface.ts';

class FakePartitions implements IEventPartitionRepository {
  days = new Set<string>();
  dropped: string[] = [];
  purgedBefore: string[] = [];
  constructor(days: string[] = []) {
    for (const d of days) this.days.add(d);
  }
  async ensure(day: string): Promise<boolean> {
    if (this.days.has(day)) return false;
    this.days.add(day);
    return true;
  }
  async list(): Promise<IEventPartition[]> {
    return [...this.days].sort().map((day) => ({
      day,
      name: `security_events_p${day.replaceAll('-', '')}`,
    }));
  }
  async drop(name: string): Promise<void> {
    const day = `${name.slice(-8, -4)}-${name.slice(-4, -2)}-${name.slice(-2)}`;
    this.days.delete(day);
    this.dropped.push(name);
  }
  async purgeAlertLinksBefore(day: string): Promise<number> {
    this.purgedBefore.push(day);
    return 0;
  }
}

const at = (iso: string) => ({ now: () => new Date(iso) });
const run = (partitions: FakePartitions, retentionDays: number, now: string) =>
  new MaintainEventPartitionsUseCase(partitions, { retentionDays }, at(now)).execute();

describe('MaintainEventPartitionsUseCase', () => {
  it('creates today and the next two days, in UTC', async () => {
    const partitions = new FakePartitions();
    // 23:30 UTC on the 5th is already the 6th in some zones; partitions follow UTC.
    const result = await run(partitions, 90, '2026-12-05T23:30:00Z');
    expect(result.created).toEqual(['2026-12-05', '2026-12-06', '2026-12-07']);
    expect(result.dropped).toEqual([]);
  });

  it('creates nothing when the partitions already exist', async () => {
    const partitions = new FakePartitions(['2026-12-05', '2026-12-06', '2026-12-07']);
    expect(await run(partitions, 90, '2026-12-05T08:00:00Z')).toEqual({
      created: [],
      dropped: [],
      alertLinksPurged: 0,
    });
  });

  it('drops days wholly older than the retention, and keeps the cutoff day', async () => {
    // Retention 3 days on 2026-12-05: the cutoff is 2026-12-02 00:00, so the 1st goes.
    const partitions = new FakePartitions(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-04']);
    const result = await run(partitions, 3, '2026-12-05T08:00:00Z');
    expect(result.dropped).toEqual(['2026-11-30', '2026-12-01']);
    expect(partitions.purgedBefore).toEqual(['2026-12-02']);
    expect([...partitions.days].sort()).toEqual([
      '2026-12-02',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ]);
  });

  it('crosses month and year ends', async () => {
    const partitions = new FakePartitions(['2026-12-31']);
    const result = await run(partitions, 1, '2027-01-01T00:00:00Z');
    expect(result.created).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
    expect(result.dropped).toEqual([]);
    const next = await run(partitions, 1, '2027-01-02T00:00:00Z');
    expect(next.dropped).toEqual(['2026-12-31']);
  });
});
