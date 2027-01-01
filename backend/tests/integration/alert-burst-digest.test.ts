import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

vi.hoisted(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'q4P8mY2v0xR5tK9wZ3nB7cF1hJ6lD0sG8aE2uI4oM5k=';
});

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');
const { UserRole } = await import('../../src/domain/enums/UserRole.ts');

class FakeTelegram {
  sent: string[] = [];
  async sendMessage(_token: string, _chat: string, text: string): Promise<void> {
    this.sent.push(text);
  }
  async getMe() {
    return { username: 'acme_bot' };
  }
  async getUpdates() {
    return [];
  }
}
const telegram = new FakeTelegram();
container.bind(TYPES.TelegramClient).toConstantValue(telegram);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;
type Deliver =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IDeliverAlertNotificationsUseCase;
type Resend =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IResendMissedAlertsUseCase;
type Process =
  import('../../src/application/interfaces/use-cases/alerts.interface.ts').IProcessAlertEventsUseCase;

const SETTINGS = '/api/settings/alerts';
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();
const processEvents = () => container.get<Process>(TYPES.ProcessAlertEventsUseCase).execute();

interface IRow {
  severity: string;
  held: boolean;
  due_in_s: number;
  status: string;
}

describe('a burst of alerts', () => {
  let admin: ISignedInUser;
  let seq = 0;

  // One event for a different agent each, so every one makes its own alert.
  const events = async (count: number, level = 12) => {
    await AppDataSource.query(`SELECT security_events_ensure_partition($1::date)`, [
      new Date().toISOString().slice(0, 10),
    ]);
    for (let i = 0; i < count; i += 1) {
      seq += 1;
      await AppDataSource.query(
        `INSERT INTO security_events
           (event_time, alert_id, rule_id, rule_level, rule_description, mitre_ids, agent_id,
            agent_name, manager_name, decoder, location, event)
         VALUES (now(), $1, '5712', $2, 'sshd: brute force', '{T1110}', $3, $4,
                 'wazuh-manager', 'sshd', 'journald', '{}')`,
        [`burst.${seq}`, level, String(100 + seq), `host-${seq}`],
      );
    }
  };

  const rows = () =>
    AppDataSource.query<IRow[]>(
      `SELECT a.severity, COALESCE(n.context->>'digest', '') = 'true' AS held, n.status,
              extract(epoch FROM n.next_attempt_at - now())::int AS due_in_s
         FROM alert_notifications n JOIN alerts a ON a.id = n.alert_id
        WHERE n.channel = 'telegram' ORDER BY n.created_at, n.id`,
    );

  const makeHeldDue = () =>
    AppDataSource.query(
      `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second'
        WHERE context->>'digest' = 'true' AND status = 'pending'`,
    );

  const configure = (digest: boolean, threshold = 5) =>
    AppDataSource.query('UPDATE alert_settings SET notify_digest = $1, digest_threshold = $2', [
      digest,
      threshold,
    ]);

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    const current = (await request(app).get(SETTINGS).set(as(admin)).expect(200)).body.data;
    await request(app)
      .put(SETTINGS)
      .set(as(admin))
      .send({
        minLevel: 10,
        groupWindowMinutes: 15,
        notifyCooldownMinutes: 0,
        notifyMinSeverity: 'high',
        notifyEvents: ['escalated', 'reopened'],
        notifyChannelFailures: false,
        notifyDigest: true,
        digestThreshold: 5,
        emailEnabled: false,
        emailRecipients: [],
        telegramEnabled: true,
        telegramChatId: '-1001234567890',
        telegramToken: TOKEN,
        version: current.version,
      })
      .expect(200);
  });

  afterAll(closeDatabase);

  beforeEach(async () => {
    telegram.sent = [];
    await configure(true);
    await AppDataSource.query('DELETE FROM alert_notifications');
  });

  it('sends the first five on their own, holds the rest, and never holds a critical one', async () => {
    await events(12);
    await events(1, 15);
    await processEvents();

    const all = await rows();
    expect(all).toHaveLength(13);
    const held = all.filter((r) => r.held);
    expect(held).toHaveLength(7);
    expect(held.every((r) => r.severity === 'high')).toBe(true);
    expect(all.filter((r) => !r.held && r.severity === 'critical')).toHaveLength(1);
    expect(all.filter((r) => !r.held)).toHaveLength(6);
  });

  it('gives every held notification the same due time, a couple of minutes ahead', async () => {
    await events(9);
    await processEvents();
    const due = (await rows()).filter((r) => r.held).map((r) => r.due_in_s);
    expect(due).toHaveLength(4);
    expect(new Set(due).size).toBe(1);
    expect(due[0]).toBeGreaterThan(100);
    expect(due[0]).toBeLessThanOrEqual(120);
  });

  it('sends the individual ones now and one digest once the hold is over', async () => {
    await events(12);
    await processEvents();

    expect(await deliver()).toMatchObject({ claimed: 5, sent: 5 });
    expect(telegram.sent).toHaveLength(5);
    expect(telegram.sent.every((t) => t.startsWith('🟠 HIGH · New alert'))).toBe(true);

    // Nothing more until the hold is over.
    expect(await deliver()).toMatchObject({ claimed: 0 });

    await makeHeldDue();
    expect(await deliver()).toMatchObject({ claimed: 7, sent: 7 });
    expect(telegram.sent).toHaveLength(6);
    const digest = telegram.sent[5]!;
    expect(digest.split('\n').slice(0, 2)).toEqual(['7 more alerts during a burst', '7 high']);
    // One rule on seven agents is one line, not seven.
    expect(digest.split('\n').filter((l) => l.startsWith('•'))).toEqual([
      '• Rule 5712 · sshd: brute force · 7 alerts on 7 agents',
    ]);
    expect((await rows()).every((r) => r.status === 'sent')).toBe(true);
  });

  it('folds a second wave into the same digest while the first is still held', async () => {
    await events(8);
    await processEvents();
    await events(4);
    await processEvents();
    const held = (await rows()).filter((r) => r.held);
    expect(held).toHaveLength(7);
    expect(new Set(held.map((r) => r.due_in_s)).size).toBe(1);

    await deliver();
    telegram.sent = [];
    await makeHeldDue();
    await deliver();
    expect(telegram.sent).toHaveLength(1);
    expect(telegram.sent[0]).toContain('7 more alerts');
  });

  it('holds nothing with the setting off, whatever the size of the burst', async () => {
    await configure(false);
    await events(12);
    await processEvents();
    expect((await rows()).filter((r) => r.held)).toHaveLength(0);
  });

  it('follows the threshold', async () => {
    await configure(true, 2);
    await events(6);
    await processEvents();
    const all = await rows();
    expect(all.filter((r) => !r.held)).toHaveLength(2);
    expect(all.filter((r) => r.held)).toHaveLength(4);
  });

  it('sends a re-sent alert on its own, not in a digest', async () => {
    await events(1);
    await processEvents();
    const [row] = await AppDataSource.query<{ id: string }[]>(
      'SELECT id FROM alert_notifications LIMIT 1',
    );
    // A held notification that gave up.
    await AppDataSource.query(
      `UPDATE alert_notifications
          SET status = 'failed', attempts = 4, last_error = 'x', failed_at = now(),
              context = '{"digest": "true"}'::jsonb
        WHERE id = $1`,
      [row!.id],
    );
    await AppDataSource.query(
      `INSERT INTO alert_channel_checks (channel, ok) VALUES ('telegram', true)`,
    );
    const result = await container
      .get<Resend>(TYPES.ResendMissedAlertsUseCase)
      .execute({ actor: { userId: admin.id, role: UserRole.ADMIN }, channel: 'telegram' });
    expect(result.queued).toBe(1);

    const [after] = await AppDataSource.query<{ context: Record<string, string> }[]>(
      'SELECT context FROM alert_notifications WHERE id = $1',
      [row!.id],
    );
    expect(after?.context).toEqual({ resent: 'true' });
  });

  it('reports how many are held on the channel in the delivery status', async () => {
    await events(9);
    await processEvents();
    const body = (await request(app).get(`${SETTINGS}/delivery`).set(as(admin)).expect(200)).body
      .data;
    expect(body.channels.find((c: { channel: string }) => c.channel === 'telegram').held).toBe(4);
  });
});
