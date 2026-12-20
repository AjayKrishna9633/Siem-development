import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { server } from '@/test/server.ts';
import { AlertSettingsPage } from './AlertSettingsPage.tsx';
import type {
  IAlertChannelTest as IAlertChannelTestResult,
  IAlertDeliveryStatus,
  IAlertSettings,
} from '../types/alertSettings.types.ts';

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const defaults: IAlertSettings = {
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
  telegramEnabled: false,
  telegramChatId: null,
  telegramTokenSet: false,
  telegramBotUsername: null,
  version: 0,
  updatedAt: '2026-12-01T10:00:00.000Z',
  encryptionAvailable: true,
  emailConfigured: true,
};

const withTelegram: IAlertSettings = {
  ...defaults,
  telegramEnabled: true,
  telegramChatId: '-1001234567890',
  telegramTokenSet: true,
  telegramBotUsername: 'acme_bot',
  version: 3,
};

const CHAT_NOT_FOUND = {
  cause: 'Chat not found',
  hint: "Telegram can't find this chat id. Check the id, send the bot a message first, or add it to the group.",
};

const quietDelivery: IAlertDeliveryStatus = {
  windowHours: 24,
  channels: [
    {
      channel: 'email',
      health: 'off',
      sent: 0,
      failed: 0,
      retrying: 0,
      held: 0,
      lastSentAt: null,
      lastFailedAt: null,
      lastError: null,
      explanation: null,
      lastTest: null,
      resendable: { willSend: 0, open: 0, closed: 0 },
    },
    {
      channel: 'telegram',
      health: 'no_data',
      sent: 0,
      failed: 0,
      retrying: 0,
      held: 0,
      lastSentAt: null,
      lastFailedAt: null,
      lastError: null,
      explanation: null,
      lastTest: null,
      resendable: { willSend: 0, open: 0, closed: 0 },
    },
  ],
  failures: [],
};

const failingDelivery: IAlertDeliveryStatus = {
  windowHours: 24,
  channels: [
    quietDelivery.channels[0]!,
    {
      channel: 'telegram',
      health: 'failing',
      sent: 2,
      failed: 1,
      retrying: 0,
      held: 0,
      lastSentAt: '2026-12-01T08:00:00.000Z',
      lastFailedAt: '2026-12-01T09:00:00.000Z',
      lastError: 'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
      explanation: CHAT_NOT_FOUND,
      lastTest: null,
      resendable: { willSend: 0, open: 0, closed: 0 },
    },
  ],
  failures: [
    {
      id: 'n1',
      alertId: '5b1f5a52-8a7e-4c1e-9d2a-0f6b3c4d5e6f',
      channel: 'telegram',
      attempts: 4,
      failedAt: '2026-12-01T09:00:00.000Z',
      error: 'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
      explanation: CHAT_NOT_FOUND,
    },
  ],
};

interface IApiLog {
  saved: Record<string, unknown>[];
  tests: number;
}

const mockApi = (
  initial: IAlertSettings,
  opts: { stale?: boolean; delivery?: IAlertDeliveryStatus } = {},
): IApiLog => {
  const log: IApiLog = { saved: [], tests: 0 };
  let current = initial;
  server.use(
    http.get('*/api/settings/alerts', () => ok(current)),
    http.get('*/api/settings/alerts/delivery', () => ok(opts.delivery ?? quietDelivery)),
    http.put('*/api/settings/alerts', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      log.saved.push(body);
      if (opts.stale) {
        current = { ...current, minLevel: 12, version: current.version + 1 };
        return HttpResponse.json(
          { statusCode: 409, message: 'changed', code: 'ALERT_SETTINGS_CHANGED_ELSEWHERE' },
          { status: 409 },
        );
      }
      const { telegramToken, ...rest } = body as { telegramToken?: string };
      current = {
        ...current,
        ...(rest as Partial<IAlertSettings>),
        telegramTokenSet:
          telegramToken === undefined ? current.telegramTokenSet : telegramToken !== '',
        version: current.version + 1,
      };
      return ok(current);
    }),
    http.post('*/api/settings/alerts/test', () => {
      log.tests += 1;
      return ok({
        results: [
          { channel: 'email', ok: true, error: null, explanation: null },
          {
            channel: 'telegram',
            ok: false,
            error: 'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
            explanation: CHAT_NOT_FOUND,
          },
        ],
      });
    }),
  );
  return log;
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <AlertSettingsPage />
      <Toaster />
    </MemoryRouter>,
  );

describe('AlertSettingsPage', () => {
  it('saves the thresholds and a parsed, deduplicated recipient list', async () => {
    const user = userEvent.setup();
    const log = mockApi(defaults);
    renderPage();
    const level = await screen.findByLabelText(/minimum wazuh level/i);
    expect(screen.getByText(/medium severity and up/i)).toBeInTheDocument();

    await user.clear(level);
    await user.type(level, '12');
    expect(screen.getByText(/high severity and up/i)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Notify from'), 'medium');
    await user.click(screen.getByRole('switch', { name: /email new alerts/i }));
    await user.type(
      screen.getByLabelText('Recipients'),
      'SOC@example.com, soc@example.com; lead@example.com',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(log.saved).toHaveLength(1));
    expect(log.saved[0]).toMatchObject({
      minLevel: 12,
      notifyMinSeverity: 'medium',
      emailEnabled: true,
      emailRecipients: ['soc@example.com', 'lead@example.com'],
      version: 0,
    });
    expect(log.saved[0]).not.toHaveProperty('telegramToken');
  });

  it('chooses which updates to an alert are announced', async () => {
    const user = userEvent.setup();
    const log = mockApi(defaults);
    renderPage();
    const escalated = await screen.findByRole('checkbox', { name: 'Escalated to Tier 2' });
    expect(escalated).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Reopened' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Assigned to someone' })).not.toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: 'Reopened' }));
    await user.click(screen.getByRole('checkbox', { name: 'Assigned to someone' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(log.saved).toHaveLength(1));
    expect(log.saved[0]).toMatchObject({ notifyEvents: ['escalated', 'assigned'] });
  });

  it('can turn off the notice that a channel stopped delivering', async () => {
    const user = userEvent.setup();
    const log = mockApi(defaults);
    renderPage();
    const toggle = await screen.findByRole('switch', {
      name: /tell the recipients when a channel stops delivering/i,
    });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(log.saved).toHaveLength(1));
    expect(log.saved[0]).toMatchObject({ notifyChannelFailures: false });
  });

  it('can turn off grouping a burst, or change when it starts', async () => {
    const user = userEvent.setup();
    const log = mockApi(defaults);
    renderPage();
    const threshold = await screen.findByLabelText(/send this many alerts on their own first/i);
    expect(threshold).toHaveValue(5);
    await user.clear(threshold);
    await user.type(threshold, '8');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(log.saved).toHaveLength(1));
    expect(log.saved[0]).toMatchObject({ notifyDigest: true, digestThreshold: 8 });

    await user.click(await screen.findByRole('switch', { name: /group a burst of alerts/i }));
    expect(screen.queryByLabelText(/send this many alerts on their own first/i)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(log.saved).toHaveLength(2));
    expect(log.saved[1]).toMatchObject({ notifyDigest: false });
  });

  it('shows how many alerts are held for a digest, only when there are some', async () => {
    mockApi(withTelegram, {
      delivery: {
        ...quietDelivery,
        channels: [quietDelivery.channels[0]!, { ...quietDelivery.channels[1]!, held: 7 }],
      },
    });
    renderPage();
    const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
    expect(within(telegram).getByText('Held')).toBeInTheDocument();
    expect(within(telegram).getByText('7')).toBeInTheDocument();
    expect(
      within(await screen.findByRole('listitem', { name: 'Email' })).queryByText('Held'),
    ).toBeNull();
  });

  it('blocks saving an invalid recipient', async () => {
    const user = userEvent.setup();
    mockApi(defaults);
    renderPage();
    await user.type(await screen.findByLabelText('Recipients'), 'not-an-address');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('never shows a stored token and keeps it unless replaced or removed', async () => {
    const user = userEvent.setup();
    const log = mockApi(withTelegram);
    renderPage();
    expect(await screen.findByLabelText('Saved bot token')).toHaveValue('');
    expect(screen.queryByLabelText('Bot token')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(log.saved).toHaveLength(1));
    expect(log.saved[0]).not.toHaveProperty('telegramToken');

    await user.click(await screen.findByRole('button', { name: 'Replace' }));
    await user.type(screen.getByLabelText('Bot token'), '123456:new-token');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(log.saved).toHaveLength(2));
    expect(log.saved[1]).toMatchObject({ telegramToken: '123456:new-token', version: 4 });
    expect(await screen.findByLabelText('Saved bot token')).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('switch', { name: /telegram/i }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(log.saved).toHaveLength(3));
    expect(log.saved[2]).toMatchObject({ telegramToken: '', telegramEnabled: false });
  });

  it('warns when Telegram is on without a token', async () => {
    const user = userEvent.setup();
    mockApi(defaults);
    renderPage();
    await user.click(await screen.findByRole('switch', { name: /telegram/i }));
    expect(screen.getByText(/needs both a bot token and a chat id/i)).toBeInTheDocument();
  });

  it('warns about a missing encryption key and unconfigured email', async () => {
    const user = userEvent.setup();
    mockApi({ ...defaults, encryptionAvailable: false, emailConfigured: false });
    renderPage();
    expect(await screen.findByText(/can still be saved/i)).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: /email new alerts/i }));
    expect(screen.getByText(/email isn.t set up yet/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Bot token'), 'abc');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows a stale-version 409 and loads the latest on request', async () => {
    const user = userEvent.setup();
    mockApi(defaults, { stale: true });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('changed');
    await user.click(within(alert).getByRole('button', { name: 'Load the latest' }));
    await waitFor(() => expect(screen.getByLabelText(/minimum wazuh level/i)).toHaveValue(12));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends a test and shows the result per channel', async () => {
    const user = userEvent.setup();
    const log = mockApi(withTelegram);
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Send test notification' }));
    const results = await screen.findByRole('list', { name: 'Test results' });
    expect(log.tests).toBe(1);
    expect(within(results).getByText('Email: sent')).toBeInTheDocument();
    expect(within(results).getByText('Telegram: failed')).toBeInTheDocument();
    expect(within(results).getByText('Chat not found')).toBeInTheDocument();
    expect(within(results).getByText(/send the bot a message first/)).toBeInTheDocument();
  });

  it('shows a failing channel with its reason and a link to the alert', async () => {
    mockApi(withTelegram, { delivery: failingDelivery });
    renderPage();
    const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
    expect(within(telegram).getByText('Not delivering')).toBeInTheDocument();
    expect(within(telegram).getByText('Chat not found')).toBeInTheDocument();
    expect(within(telegram).getByText(/send the bot a message first/)).toBeInTheDocument();
    expect(within(telegram).getByText(/Technical detail: .*chat not found/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Recent failed notifications' });
    expect(within(table).getByRole('link', { name: 'Open alert' })).toHaveAttribute(
      'href',
      '/alerts?alert=5b1f5a52-8a7e-4c1e-9d2a-0f6b3c4d5e6f',
    );
  });

  it('shows the reason once when the last test is what failed', async () => {
    const failedTest = {
      ok: false,
      at: '2026-12-01T09:00:00.000Z',
      error: failingDelivery.channels[1]!.lastError,
      explanation: CHAT_NOT_FOUND,
    };
    mockApi(withTelegram, {
      delivery: {
        ...failingDelivery,
        channels: [
          failingDelivery.channels[0]!,
          { ...failingDelivery.channels[1]!, lastTest: failedTest },
        ],
      },
    });
    renderPage();
    const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
    expect(within(telegram).getByText(/Last test:/)).toBeInTheDocument();
    expect(within(telegram).getAllByText('Chat not found')).toHaveLength(1);
    expect(within(telegram).getAllByText(/send the bot a message first/)).toHaveLength(1);
  });

  it('shows a real failure as well when the last test failed for another reason', async () => {
    const otherTest = {
      ok: false,
      at: '2026-12-01T09:30:00.000Z',
      error: 'Telegram did not answer within 10 seconds',
      explanation: {
        cause: "SIEMple can't reach Telegram",
        hint: 'Check that the server can connect to api.telegram.org.',
      },
    };
    mockApi(withTelegram, {
      delivery: {
        ...failingDelivery,
        channels: [
          failingDelivery.channels[0]!,
          { ...failingDelivery.channels[1]!, lastTest: otherTest },
        ],
      },
    });
    renderPage();
    const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
    expect(within(telegram).getByText("SIEMple can't reach Telegram")).toBeInTheDocument();
    expect(within(telegram).getByText('Chat not found')).toBeInTheDocument();
  });

  it('says so when nothing has failed', async () => {
    mockApi(withTelegram);
    renderPage();
    expect(await screen.findByText('No failed notifications.')).toBeInTheDocument();
    const telegram = screen.getByRole('listitem', { name: 'Telegram' });
    expect(within(telegram).getByText('No data yet')).toBeInTheDocument();
  });

  it('shows an error and loads again on Try again', async () => {
    const user = userEvent.setup();
    mockApi(withTelegram);
    let calls = 0;
    server.use(
      http.get('*/api/settings/alerts/delivery', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ statusCode: 500, message: 'down' }, { status: 500 })
          : ok(quietDelivery);
      }),
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No failed notifications.')).toBeInTheDocument();
  });

  it('keeps the raw error when the cause is not recognised', async () => {
    const unknown = {
      ...failingDelivery,
      channels: [
        quietDelivery.channels[0]!,
        {
          ...failingDelivery.channels[1]!,
          explanation: null,
          lastError: 'Something odd happened',
        },
      ],
    };
    mockApi(withTelegram, { delivery: unknown });
    renderPage();
    const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
    expect(within(telegram).getByText('Something odd happened')).toBeInTheDocument();
    expect(within(telegram).queryByText(/Technical detail/)).toBeNull();
  });

  describe('re-sending missed alerts', () => {
    const missed = (
      health: 'working' | 'failing' | 'off',
      resendable = { willSend: 2, open: 2, closed: 1 },
    ): IAlertDeliveryStatus => ({
      ...quietDelivery,
      channels: [quietDelivery.channels[0]!, { ...quietDelivery.channels[1]!, health, resendable }],
    });
    const resendHandler = (bodies: unknown[], result = { queued: 2, skippedClosed: 1 }) =>
      server.use(
        http.post('*/api/settings/alerts/delivery/resend', async ({ request }) => {
          bodies.push(await request.json());
          return ok(result);
        }),
      );

    it('offers to re-send, asks first, and says how many were queued', async () => {
      const user = userEvent.setup();
      const bodies: unknown[] = [];
      mockApi(withTelegram, { delivery: missed('working') });
      resendHandler(bodies);
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Re-send 2 missed alerts' }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(/will be sent to Telegram now/)).toBeInTheDocument();
      expect(
        within(dialog).getByText(/1 for an alert that is no longer open will be skipped/),
      ).toBeInTheDocument();
      expect(bodies).toEqual([]);

      await user.click(within(dialog).getByRole('button', { name: 'Send them now' }));
      await waitFor(() => expect(bodies).toEqual([{ channel: 'telegram' }]));
      expect(await screen.findByText('2 missed alerts queued for Telegram.')).toBeInTheDocument();
    });

    it('does nothing when the question is cancelled', async () => {
      const user = userEvent.setup();
      const bodies: unknown[] = [];
      mockApi(withTelegram, { delivery: missed('working') });
      resendHandler(bodies);
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Re-send 2 missed alerts' }));
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: /cancel/i }),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(bodies).toEqual([]);
    });

    it('says how many of the missed alerts the newest-first limit covers', async () => {
      mockApi(withTelegram, {
        delivery: missed('working', { willSend: 20, open: 35, closed: 0 }),
      });
      renderPage();
      expect(
        await screen.findByRole('button', { name: 'Re-send the newest 20 of 35 missed alerts' }),
      ).toBeInTheDocument();
    });

    it('is held back while the channel is failing, and says to send a test first', async () => {
      mockApi(withTelegram, { delivery: missed('failing') });
      renderPage();
      expect(await screen.findByRole('button', { name: 'Re-send 2 missed alerts' })).toBeDisabled();
      expect(screen.getByText(/Send a test notification first/)).toBeInTheDocument();
    });

    it('is not offered when nothing is left to send, or the channel is off', async () => {
      mockApi(withTelegram, {
        delivery: missed('working', { willSend: 0, open: 0, closed: 3 }),
      });
      renderPage();
      await screen.findByRole('listitem', { name: 'Telegram' });
      expect(screen.queryByRole('button', { name: /Re-send/ })).toBeNull();
    });

    it('shows the reason when the server refuses', async () => {
      const user = userEvent.setup();
      mockApi(withTelegram, { delivery: missed('working') });
      server.use(
        http.post('*/api/settings/alerts/delivery/resend', () =>
          HttpResponse.json(
            {
              statusCode: 409,
              message: 'This channel is still failing',
              code: 'ALERT_CHANNEL_FAILING',
            },
            { status: 409 },
          ),
        ),
      );
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Re-send 2 missed alerts' }));
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send them now' }),
      );
      expect(await screen.findByText('This channel is still failing')).toBeInTheDocument();
    });
  });

  describe('last test', () => {
    const withTest = (lastTest: IAlertChannelTestResult | null): IAlertDeliveryStatus => ({
      ...quietDelivery,
      channels: [quietDelivery.channels[0]!, { ...quietDelivery.channels[1]!, lastTest }],
    });

    it('shows a test that went through', async () => {
      mockApi(withTelegram, {
        delivery: withTest({
          ok: true,
          at: '2026-12-01T09:00:00.000Z',
          error: null,
          explanation: null,
        }),
      });
      renderPage();
      const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
      expect(within(telegram).getByText(/Last test:/)).toBeInTheDocument();
      expect(within(telegram).getByText('sent')).toBeInTheDocument();
    });

    it('shows a failed test with its plain cause', async () => {
      mockApi(withTelegram, {
        delivery: withTest({
          ok: false,
          at: '2026-12-01T09:00:00.000Z',
          error: 'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
          explanation: CHAT_NOT_FOUND,
        }),
      });
      renderPage();
      const telegram = await screen.findByRole('listitem', { name: 'Telegram' });
      expect(within(telegram).getByText('failed')).toBeInTheDocument();
      expect(within(telegram).getByText('Chat not found')).toBeInTheDocument();
    });
  });

  describe('Check now', () => {
    const check = (body: unknown) =>
      server.use(http.post('*/api/settings/alerts/telegram/check', () => ok(body)));

    it('names the bot Telegram confirms', async () => {
      const user = userEvent.setup();
      mockApi({ ...withTelegram, telegramBotUsername: null });
      check({ ok: true, username: 'acme_bot', error: null, explanation: null });
      renderPage();
      expect(await screen.findByText(/Not checked with Telegram/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Check now' }));
      expect(await screen.findByText('Bot: @acme_bot')).toBeInTheDocument();
    });

    it('says why when Telegram rejects the token, and keeps the known bot', async () => {
      const user = userEvent.setup();
      mockApi(withTelegram);
      check({
        ok: false,
        username: null,
        error: 'Telegram refused the request (HTTP 401: Unauthorized)',
        explanation: {
          cause: 'Telegram rejected the bot token',
          hint: 'The token is wrong or was revoked. Copy the current token from @BotFather and replace it.',
        },
      });
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Check now' }));
      expect(await screen.findByText('Telegram rejected the bot token')).toBeInTheDocument();
      expect(screen.getByText('Bot: @acme_bot')).toBeInTheDocument();
    });

    it('is not offered while a new token is being typed', async () => {
      mockApi(defaults);
      renderPage();
      await screen.findByLabelText('Bot token');
      expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
    });
  });

  describe('saved bot', () => {
    it('names the bot Telegram confirmed', async () => {
      mockApi(withTelegram);
      renderPage();
      expect(await screen.findByText('Bot: @acme_bot')).toBeInTheDocument();
    });

    it('says when the token was never checked', async () => {
      mockApi({ ...withTelegram, telegramBotUsername: null });
      renderPage();
      expect(await screen.findByText(/Not checked with Telegram/)).toBeInTheDocument();
    });
  });

  describe('Find chat ID', () => {
    const chats = {
      chats: [
        { id: '-1001234567890', type: 'supergroup', title: 'SOC alerts' },
        { id: '42', type: 'private', title: 'Ana Silva' },
      ],
      error: null,
      explanation: null,
    };
    const answer = (body: unknown, bodies: unknown[] = []) =>
      server.use(
        http.post('*/api/settings/alerts/telegram/chats', async ({ request }) => {
          bodies.push(await request.json());
          return ok(body);
        }),
      );

    it('needs a token to look with', async () => {
      mockApi(defaults);
      renderPage();
      expect(await screen.findByRole('button', { name: 'Find chat ID' })).toBeDisabled();
    });

    it('looks with the typed token, lists the chats, and fills the field from one', async () => {
      const user = userEvent.setup();
      const bodies: unknown[] = [];
      mockApi(defaults);
      answer(chats, bodies);
      renderPage();
      await user.type(
        await screen.findByLabelText('Bot token'),
        '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ',
      );
      await user.click(screen.getByRole('button', { name: 'Find chat ID' }));

      const list = await screen.findByRole('list', { name: 'Chats the bot has seen' });
      expect(within(list).getByText('SOC alerts')).toBeInTheDocument();
      expect(within(list).getByText(/Supergroup · -1001234567890/)).toBeInTheDocument();
      expect(within(list).getByText(/Private chat · 42/)).toBeInTheDocument();
      expect(bodies).toEqual([{ telegramToken: '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ' }]);

      await user.click(within(list).getByRole('button', { name: 'Use SOC alerts' }));
      expect(screen.getByPlaceholderText('-1001234567890')).toHaveValue('-1001234567890');
    });

    it('looks with the saved token when none is typed', async () => {
      const user = userEvent.setup();
      const bodies: unknown[] = [];
      mockApi(withTelegram);
      answer(chats, bodies);
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Find chat ID' }));
      await screen.findByRole('list', { name: 'Chats the bot has seen' });
      expect(bodies).toEqual([{}]);
    });

    it('says what to do when the bot has seen no chats', async () => {
      const user = userEvent.setup();
      mockApi(withTelegram);
      answer({ chats: [], error: null, explanation: null });
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Find chat ID' }));
      expect(await screen.findByText(/No chats yet/)).toBeInTheDocument();
    });

    it("shows Telegram's reason, with a plain cause, when it refuses", async () => {
      const user = userEvent.setup();
      mockApi(withTelegram);
      answer({
        chats: [],
        error:
          "Telegram refused the request (HTTP 409: Conflict: can't use getUpdates method while webhook is active)",
        explanation: {
          cause: 'This bot has a webhook set',
          hint: 'Telegram only lets one reader at a time. Enter the chat id by hand, or remove the webhook from the bot.',
        },
      });
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Find chat ID' }));
      expect(await screen.findByText('This bot has a webhook set')).toBeInTheDocument();
      expect(screen.getByText(/Enter the chat id by hand/)).toBeInTheDocument();
    });

    it('shows a failed request in the form', async () => {
      const user = userEvent.setup();
      mockApi(withTelegram);
      server.use(
        http.post('*/api/settings/alerts/telegram/chats', () =>
          HttpResponse.json(
            { statusCode: 400, message: 'Enter the bot token first' },
            { status: 400 },
          ),
        ),
      );
      renderPage();
      await user.click(await screen.findByRole('button', { name: 'Find chat ID' }));
      expect(await screen.findByText('Enter the bot token first')).toBeInTheDocument();
    });
  });

  describe('Telegram guide', () => {
    it('is collapsed until opened, and explains the chat id formats', async () => {
      const user = userEvent.setup();
      mockApi(defaults);
      renderPage();
      const summary = await screen.findByText('How to set up Telegram');
      const guide = summary.closest('details')!;
      expect(guide).not.toHaveAttribute('open');

      await user.click(summary);
      expect(guide).toHaveAttribute('open');
      expect(within(guide).getByText(/@BotFather and send \/newbot/)).toBeInTheDocument();
      const formats = within(guide).getByRole('list', { name: 'Chat id formats' });
      expect(within(formats).getByText('-1001234567890')).toBeInTheDocument();
      expect(within(formats).getByText('@channelname')).toBeInTheDocument();
      expect(within(guide).getByText(/Do not share it/)).toBeInTheDocument();
    });

    it('says uptime alerts are set up separately', async () => {
      mockApi(defaults);
      renderPage();
      expect(await screen.findByText(/Saving here does not set them up/)).toBeInTheDocument();
    });
  });
});
