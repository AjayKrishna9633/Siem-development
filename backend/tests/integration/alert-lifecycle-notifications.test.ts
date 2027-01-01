import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

vi.hoisted(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'q4P8mY2v0xR5tK9wZ3nB7cF1hJ6lD0sG8aE2uI4oM5k=';
});

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');

class FakeTelegram {
  sent: { chatId: string; text: string }[] = [];
  async sendMessage(_token: string, chatId: string, text: string): Promise<void> {
    this.sent.push({ chatId, text });
  }
}
const telegram = new FakeTelegram();
container.bind(TYPES.TelegramClient).toConstantValue(telegram);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;
type Deliver =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IDeliverAlertNotificationsUseCase;

const SETTINGS = '/api/settings/alerts';
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();

interface IOutboxRow {
  channel: string;
  event: string;
  context: Record<string, string | null> | null;
}

describe('alert lifecycle notifications', () => {
  let admin: ISignedInUser;
  let analyst: ISignedInUser;

  // Saves are limited to 10 a minute per admin, so only the first one goes through the API.
  const saveSettings = async (extra: Record<string, unknown>) => {
    const current = (await request(app).get(SETTINGS).set(as(admin)).expect(200)).body.data;
    return request(app)
      .put(SETTINGS)
      .set(as(admin))
      .send({
        minLevel: 10,
        groupWindowMinutes: 15,
        notifyCooldownMinutes: 30,
        notifyMinSeverity: 'high',
        notifyEvents: ['escalated', 'reopened'],
        notifyChannelFailures: true,
        notifyDigest: true,
        digestThreshold: 5,
        emailEnabled: false,
        emailRecipients: [],
        telegramEnabled: true,
        telegramChatId: '-1001234567890',
        version: current.version,
        ...extra,
      });
  };

  const configure = (events: string[], telegramEnabled = true) =>
    AppDataSource.query(
      'UPDATE alert_settings SET notify_events = $1, telegram_enabled = $2 WHERE id = 1',
      [events, telegramEnabled],
    );

  const insertAlert = async (severity = 'high', status = 'new') => {
    const [alert] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
         mitre_ids, first_seen, last_seen, last_event_id, last_event_time, status, notified_at)
       VALUES ('5712', 12, 'sshd: brute force', $1, '001', 'web-01', '{T1110}',
               now(), now(), 1, now(), $2, now() - interval '1 day')
       RETURNING id`,
      [severity, status],
    );
    if (!alert) throw new Error('no alert');
    return alert.id;
  };

  const versionOf = async (id: string): Promise<number> =>
    (
      await AppDataSource.query<{ version: number }[]>('SELECT version FROM alerts WHERE id = $1', [
        id,
      ])
    )[0]!.version;

  const outbox = (id: string) =>
    AppDataSource.query<IOutboxRow[]>(
      'SELECT channel, event, context FROM alert_notifications WHERE alert_id = $1 ORDER BY created_at',
      [id],
    );

  const status = async (id: string, to: string, expect_ = 200) =>
    request(app)
      .patch(`/api/alerts/${id}/status`)
      .set(as(admin))
      .send({ status: to, version: await versionOf(id) })
      .expect(expect_);

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    analyst = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');
    expect((await saveSettings({ telegramToken: TOKEN })).status).toBe(200);
  });

  afterAll(closeDatabase);

  beforeEach(async () => {
    telegram.sent = [];
    await AppDataSource.query('DELETE FROM alert_notifications');
    await configure(['escalated', 'reopened']);
  });

  it('announces an escalation, whatever the severity, and says who did it', async () => {
    const low = await insertAlert('low');
    await request(app)
      .post(`/api/alerts/${low}/escalate`)
      .set(as(admin))
      .send({ version: await versionOf(low) })
      .expect(200);

    expect(await outbox(low)).toEqual([
      expect.objectContaining({
        channel: 'telegram',
        event: 'escalated',
        context: { actorName: 'First Admin', assigneeName: null, status: null },
      }),
    ]);
    expect(await deliver()).toMatchObject({ claimed: 1, sent: 1 });
    expect(telegram.sent[0]?.text).toContain('🔵 LOW · Escalated to Tier 2 by First Admin');
    expect(telegram.sent[0]?.text).toContain(`/alerts?alert=${low}`);
  });

  it('leaves the cooldown alone: notified_at does not move', async () => {
    const id = await insertAlert();
    const before = (
      await AppDataSource.query<{ n: string }[]>(
        'SELECT notified_at::text AS n FROM alerts WHERE id = $1',
        [id],
      )
    )[0]!.n;
    await request(app)
      .post(`/api/alerts/${id}/escalate`)
      .set(as(admin))
      .send({ version: await versionOf(id) })
      .expect(200);
    const after = (
      await AppDataSource.query<{ n: string }[]>(
        'SELECT notified_at::text AS n FROM alerts WHERE id = $1',
        [id],
      )
    )[0]!.n;
    expect(after).toBe(before);
  });

  it('says nothing for routine moves, assignment and closing by default', async () => {
    const id = await insertAlert();
    await status(id, 'acknowledged');
    await request(app)
      .patch(`/api/alerts/${id}/assignee`)
      .set(as(admin))
      .send({ assigneeId: analyst.id, version: await versionOf(id) })
      .expect(200);
    await status(id, 'resolved');
    expect(await outbox(id)).toEqual([]);
  });

  it('announces a reopened alert', async () => {
    const id = await insertAlert('high', 'resolved');
    await status(id, 'investigating');
    expect(await outbox(id)).toEqual([expect.objectContaining({ event: 'reopened' })]);
    await deliver();
    expect(telegram.sent[0]?.text).toContain('🟠 HIGH · Reopened by First Admin');
  });

  it('announces assignment and closing when they are turned on, but not unassigning', async () => {
    await configure(['assigned', 'closed']);
    const id = await insertAlert();
    await request(app)
      .patch(`/api/alerts/${id}/assignee`)
      .set(as(admin))
      .send({ assigneeId: analyst.id, version: await versionOf(id) })
      .expect(200);
    await request(app)
      .patch(`/api/alerts/${id}/assignee`)
      .set(as(admin))
      .send({ assigneeId: null, version: await versionOf(id) })
      .expect(200);
    await status(id, 'false_positive');

    const rows = await outbox(id);
    expect(rows.map((r) => r.event)).toEqual(['assigned', 'closed']);
    expect(rows[0]?.context?.assigneeName).toBeTruthy();
    expect(rows[1]?.context?.status).toBe('false_positive');
    await deliver();
    // A batch is claimed together, so the order the messages go out in isn't fixed.
    const texts = telegram.sent.map((m) => m.text);
    expect(texts.some((t) => /HIGH · Assigned to .* by First Admin/.test(t))).toBe(true);
    expect(texts.some((t) => t.includes('HIGH · Closed as a false positive by First Admin'))).toBe(
      true,
    );
  });

  it('keeps quiet events quiet: below "Notify from" only escalation is announced', async () => {
    await configure(['assigned', 'reopened', 'closed']);
    const id = await insertAlert('low');
    await status(id, 'resolved');
    await status(id, 'investigating');
    expect(await outbox(id)).toEqual([]);
  });

  it('queues nothing when no channel is on', async () => {
    await configure(['escalated', 'reopened'], false);
    const id = await insertAlert();
    await request(app)
      .post(`/api/alerts/${id}/escalate`)
      .set(as(admin))
      .send({ version: await versionOf(id) })
      .expect(200);
    expect(await outbox(id)).toEqual([]);
  });

  it('queues nothing for a change that is refused', async () => {
    const id = await insertAlert();
    await request(app)
      .post(`/api/alerts/${id}/escalate`)
      .set(as(admin))
      .send({ version: 99 })
      .expect(409);
    expect(await outbox(id)).toEqual([]);
  });

  it('rejects a setting that is not an event', async () => {
    expect((await saveSettings({ notifyEvents: ['created'] })).status).toBe(400);
  });
});
