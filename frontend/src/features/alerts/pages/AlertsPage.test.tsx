import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore, type Permission } from '@/features/auth';
import { AlertsPage } from './AlertsPage.tsx';
import type { IAlert, IAlertDetail } from '../types/alert.types.ts';

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const ID = '5b1f5a52-8a7e-4c1e-9d2a-0f6b3c4d5e6f';
const T1: Permission[] = ['alerts.view', 'alerts.triage', 'alerts.close_fp', 'agents.view'];
const T2: Permission[] = [...T1, 'alerts.work_escalated'];

const makeAlert = (patch: Partial<IAlert> = {}): IAlert => ({
  id: ID,
  source: 'wazuh',
  rule: {
    id: '5712',
    ref: null,
    name: null,
    level: 10,
    description: 'sshd: brute force',
    mitre: ['T1110'],
  },
  severity: 'medium',
  agent: { id: '001', name: 'web-01' },
  groupKey: null,
  count: 12,
  firstSeen: '2026-12-12T09:00:00.000000Z',
  lastSeen: '2026-12-12T09:10:00.000000Z',
  lastEvent: { id: '42', time: '2026-12-12T09:10:00.000000Z' },
  status: 'new',
  assignee: null,
  escalated: false,
  notifiedAt: null,
  version: 0,
  createdAt: '2026-12-12T09:00:01.000Z',
  updatedAt: '2026-12-12T09:00:01.000Z',
  ...patch,
});

const detailOf = (alert: IAlert): IAlertDetail => ({
  alert,
  notes: [],
  events: { items: [], nextCursor: null },
});

const signInAs = (permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't1_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });

afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

const RULE_ID = '00000000-0000-4000-8000-000000000042';

const makeRuleAlert = (patch: Partial<IAlert> = {}): IAlert =>
  makeAlert({
    source: 'rule',
    rule: {
      id: RULE_ID,
      ref: RULE_ID,
      name: 'SSH password guessing',
      level: null,
      description: null,
      mitre: ['T1110'],
    },
    agent: { id: null, name: null },
    groupKey: '203.0.113.7',
    lastEvent: null,
    ...patch,
  });

const mockRule = (source: 'events' | 'audit') => {
  const requested: string[] = [];
  server.use(
    http.get('*/api/rules/:id', ({ params }) => {
      requested.push(String(params.id));
      return ok({ id: params.id, source, version: 0 });
    }),
  );
  return requested;
};

const mockApi = (alert: IAlert = makeAlert()) => {
  const state = { alert, lists: [] as URLSearchParams[], writes: [] as unknown[] };
  server.use(
    http.get('*/api/alerts/summary', () =>
      ok({
        open: { critical: 2, high: 3, medium: 4, low: 1 },
        openTotal: 10,
        unassigned: 6,
        escalated: 1,
        assignedToMe: 2,
      }),
    ),
    http.get('*/api/alerts/assignees', () =>
      ok([
        { id: 'me', name: 'me', role: 't1_analyst', canWorkEscalated: false },
        { id: 't2', name: 'tier2', role: 't2_analyst', canWorkEscalated: true },
      ]),
    ),
    http.get('*/api/alerts/:id/history', () => ok([])),
    http.get('*/api/alerts/:id', () => ok(detailOf(state.alert))),
    http.get('*/api/alerts', ({ request }) => {
      state.lists.push(new URL(request.url).searchParams);
      return ok({ items: [state.alert], nextCursor: null });
    }),
    http.get('*/api/agents', () => ok([])),
  );
  return state;
};

const renderPage = (url = '/alerts') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/alerts" element={<AlertsPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('AlertsPage', () => {
  it('can show alerts of every status', async () => {
    signInAs(T1);
    const api = mockApi();
    renderPage();
    const status = await screen.findByLabelText('Status:');
    await userEvent.selectOptions(status, 'All statuses');
    await waitFor(() =>
      expect(api.lists.at(-1)?.get('status')).toBe(
        'new,acknowledged,investigating,resolved,false_positive',
      ),
    );
    expect(screen.getByRole('option', { name: 'All statuses', selected: true })).toBeVisible();

    await userEvent.selectOptions(status, 'Open');
    await waitFor(() => expect(api.lists.at(-1)?.has('status')).toBe(false));
  });

  it('opens on one MITRE technique, and shows all again when it is removed', async () => {
    signInAs(T1);
    const api = mockApi();
    renderPage('/alerts?severity=high&technique=T1110');

    const chip = await screen.findByRole('button', { name: 'Remove technique T1110' });
    expect(chip).toHaveTextContent('T1110Brute Force');
    expect(await screen.findByText('sshd: brute force')).toBeInTheDocument();
    expect(api.lists.at(-1)?.get('mitre')).toBe('T1110');
    expect(api.lists.at(-1)?.get('severity')).toBe('high');

    await userEvent.click(chip);
    await waitFor(() => expect(api.lists.at(-1)?.has('mitre')).toBe(false));
    expect(api.lists.at(-1)?.get('severity')).toBe('high');
    expect(screen.queryByRole('button', { name: /Remove technique/ })).not.toBeInTheDocument();
  });

  it('opens on one detection rule, archived or not, and shows all again when it is removed', async () => {
    signInAs(T1);
    const api = mockApi(makeRuleAlert());
    server.use(
      http.get('*/api/rules/:id', ({ params }) =>
        ok({
          id: params.id,
          name: 'Sudo to root',
          version: 1,
          archivedAt: '2026-12-20T10:00:00.000Z',
        }),
      ),
    );
    renderPage(`/alerts?rule=${RULE_ID}&severity=high&status=all`);

    const chip = await screen.findByRole('button', { name: 'Remove rule filter: Sudo to root' });
    expect(chip).toHaveTextContent('Sudo to root');
    expect(api.lists.at(-1)?.get('rule')).toBe(RULE_ID);

    await userEvent.click(chip);
    await waitFor(() => expect(api.lists.at(-1)?.has('rule')).toBe(false));
    expect(api.lists.at(-1)?.get('severity')).toBe('high');
    expect(api.lists.at(-1)?.get('status')).toContain('resolved');
    expect(screen.queryByRole('button', { name: /Remove rule filter/ })).not.toBeInTheDocument();
  });

  it("still lists a rule's alerts when its name cannot be loaded", async () => {
    signInAs(T1);
    const api = mockApi(makeRuleAlert());
    let asked = 0;
    server.use(
      http.get('*/api/rules/:id', () => {
        asked += 1;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    renderPage(`/alerts?rule=${RULE_ID}`);
    const table = await screen.findByRole('table', { name: 'Alerts' });
    await waitFor(() => expect(table).toHaveTextContent('SSH password guessing'));
    await waitFor(() => expect(asked).toBe(1));
    const chip = screen.getByRole('button', { name: 'Remove rule filter: Detection rule' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.click(chip);
    await waitFor(() => expect(api.lists.at(-1)?.has('rule')).toBe(false));
  });

  it('shows the KPI row and open alerts of the last 30 days', async () => {
    signInAs(T1);
    const api = mockApi();
    renderPage();

    expect(await screen.findByText('sshd: brute force')).toBeInTheDocument();
    expect(await screen.findByText('Open critical')).toBeInTheDocument();
    expect(screen.getByText('Open medium and low')).toBeInTheDocument();
    const params = api.lists.at(-1) as URLSearchParams;
    expect(params.get('status')).toBeNull();
    expect(params.get('limit')).toBe('50');
    // No end is sent: this computer's clock may be behind.
    expect(params.has('to')).toBe(false);
    const ago = Date.now() - Date.parse(params.get('from') ?? '');
    expect(ago).toBeGreaterThanOrEqual(30 * 86_400_000);
    expect(ago).toBeLessThan(30 * 86_400_000 + 60_000);
  });

  it("shows a SIEMple rule's alert by name, without a level, agent or rule id", async () => {
    signInAs(T1);
    mockApi(makeRuleAlert());
    mockRule('events');
    renderPage(`/alerts?alert=${ID}`);

    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Matched on')).toBeInTheDocument();
    expect(within(drawer).getByText('203.0.113.7')).toBeInTheDocument();
    expect(within(drawer).getByText('No agent')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Alerts', hidden: true });
    await waitFor(() => expect(table).toHaveTextContent('SSH password guessing'));
    expect(table).toHaveTextContent('203.0.113.7');
    expect(screen.queryByTitle('Wazuh rule level')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(RULE_ID);
    expect(drawer).not.toHaveTextContent(/level/);
    expect(await within(drawer).findByText('No linked events.')).toBeInTheDocument();
  });

  it('links a SIEMple alert to its rule, and leaves a Wazuh rule as plain text', async () => {
    signInAs(T1);
    mockApi(makeRuleAlert());
    mockRule('events');
    const { unmount } = renderPage(`/alerts?alert=${ID}`);
    const link = await screen.findByRole('link', { name: 'SSH password guessing' });
    expect(link).toHaveAttribute('href', `/rules?rule=${RULE_ID}`);
    unmount();

    // Nothing asks for a rule here: an unmocked request would fail the test.
    mockApi();
    renderPage(`/alerts?alert=${ID}`);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('5712')).toBeInTheDocument();
    expect(within(drawer).queryByRole('link', { name: '5712' })).not.toBeInTheDocument();
  });

  it('says how many audit entries an audit rule counted', async () => {
    signInAs(T2);
    mockApi(makeRuleAlert({ count: 5 }));
    const requested = mockRule('audit');
    renderPage(`/alerts?alert=${ID}`);
    expect(await screen.findByText(/counts audit log entries/)).toHaveTextContent(
      'there are no linked events: 5 entries counted.',
    );
    expect(requested).toEqual([RULE_ID]);
    expect(screen.queryByText('No linked events.')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /audit log/ })).not.toBeInTheDocument();
  });

  it('opens the audit log at the time of the alert for people who may read it', async () => {
    signInAs([...T2, 'audit.view']);
    mockApi(makeRuleAlert({ count: 1, lastSeen: '2026-12-12T09:00:00.000000Z' }));
    mockRule('audit');
    renderPage(`/alerts?alert=${ID}`);
    const link = await screen.findByRole('link', { name: /audit log/ });
    expect(screen.getByText(/1 entry counted/)).toBeInTheDocument();
    const url = new URL(link.getAttribute('href') ?? '', 'http://siemple.test');
    expect(url.pathname).toBe('/audit');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      range: 'custom',
      from: '2026-12-12T09:00:00.000Z',
      to: '2026-12-12T09:00:01.000Z',
    });
  });

  it('still shows the alert when its rule cannot be loaded', async () => {
    signInAs(T1);
    mockApi(makeRuleAlert());
    server.use(http.get('*/api/rules/:id', () => new HttpResponse(null, { status: 500 })));
    renderPage(`/alerts?alert=${ID}`);
    expect(await screen.findByText('No linked events.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SSH password guessing' })).toBeInTheDocument();
  });

  it('shows the events of an event rule without asking for the rule', async () => {
    signInAs(T1);
    const alert = makeRuleAlert();
    mockApi(alert);
    const link = { id: '42', time: alert.lastSeen, expired: true, event: null };
    server.use(
      http.get(`*/api/alerts/${ID}`, () =>
        ok({ alert, notes: [], events: { items: [link], nextCursor: null } }),
      ),
    );
    renderPage(`/alerts?alert=${ID}`);
    expect(await screen.findByText('Expired event 42')).toBeInTheDocument();
  });

  it('filters to the alerts assigned to me', async () => {
    signInAs(T1);
    const api = mockApi();
    renderPage();
    await screen.findByText('sshd: brute force');

    await userEvent.click(screen.getByRole('button', { name: 'Assigned to me' }));
    await waitFor(() => expect(api.lists.at(-1)?.get('mine')).toBe('true'));
  });

  it('opens the drawer with the actions this user may take', async () => {
    signInAs(T1);
    mockApi();
    renderPage(`/alerts?alert=${ID}`);

    const drawer = await screen.findByRole('dialog', { name: 'Alert' });
    const actions = await within(drawer).findByRole('group', { name: 'Change status' });
    expect(
      within(actions)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Acknowledge', 'Investigate', 'Resolve', 'False positive', 'Escalate']);
    expect(within(drawer).getByRole('textbox', { name: 'New note' })).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: /T1110/ })).toHaveAttribute(
      'href',
      'https://attack.mitre.org/techniques/T1110/',
    );
  });

  it('shows Tier 1 no actions on an escalated alert, and Tier 2 all of them', async () => {
    signInAs(T1);
    mockApi(makeAlert({ escalated: true }));
    const { unmount } = renderPage(`/alerts?alert=${ID}`);
    const drawer = await screen.findByRole('dialog', { name: 'Alert' });
    expect(
      await within(drawer).findByText(/only Tier 2 analysts and administrators/),
    ).toBeVisible();
    expect(within(drawer).queryByRole('group', { name: 'Change status' })).toBeNull();
    expect(within(drawer).queryByRole('textbox', { name: 'New note' })).toBeNull();
    unmount();

    signInAs(T2);
    renderPage(`/alerts?alert=${ID}`);
    const again = await screen.findByRole('dialog', { name: 'Alert' });
    const actions = await within(again).findByRole('group', { name: 'Change status' });
    expect(within(actions).getByRole('button', { name: 'Resolve' })).toBeInTheDocument();
    expect(within(actions).queryByRole('button', { name: 'Escalate' })).toBeNull();
  });

  it('shows no actions to a user who can only view', async () => {
    signInAs(['alerts.view', 'agents.view']);
    mockApi();
    renderPage(`/alerts?alert=${ID}`);
    const drawer = await screen.findByRole('dialog', { name: 'Alert' });
    expect(await within(drawer).findByText(/can view this alert but not change it/)).toBeVisible();
  });

  it('changes the status with the version it read', async () => {
    signInAs(T1);
    const api = mockApi();
    server.use(
      http.patch('*/api/alerts/:id/status', async ({ request }) => {
        const body = (await request.json()) as { status: IAlert['status']; version: number };
        api.writes.push(body);
        api.alert = makeAlert({ status: body.status, version: 1 });
        return ok(api.alert);
      }),
    );
    renderPage(`/alerts?alert=${ID}`);
    const drawer = await screen.findByRole('dialog', { name: 'Alert' });
    await userEvent.click(await within(drawer).findByRole('button', { name: 'Investigate' }));

    await waitFor(() => expect(api.writes).toEqual([{ status: 'investigating', version: 0 }]));
    await waitFor(() =>
      expect(within(drawer).queryByRole('button', { name: 'Investigate' })).toBeNull(),
    );
    expect(within(drawer).getByRole('button', { name: 'Resolve' })).toBeInTheDocument();
  });

  it('explains a change made elsewhere and reloads the alert', async () => {
    signInAs(T1);
    const api = mockApi();
    server.use(
      http.patch('*/api/alerts/:id/status', () => {
        api.alert = makeAlert({ status: 'investigating', version: 1 });
        return HttpResponse.json(
          { statusCode: 409, message: 'changed', code: 'ALERT_CHANGED_ELSEWHERE' },
          { status: 409 },
        );
      }),
    );
    renderPage(`/alerts?alert=${ID}`);
    const drawer = await screen.findByRole('dialog', { name: 'Alert' });
    await userEvent.click(await within(drawer).findByRole('button', { name: 'Acknowledge' }));

    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      /Someone else changed this alert/,
    );
    expect(await within(drawer).findByText('Investigating', { selector: 'span' })).toBeVisible();
    expect(within(drawer).queryByRole('button', { name: 'Acknowledge' })).toBeNull();
  });

  it('adds a note', async () => {
    signInAs(T1);
    const api = mockApi();
    server.use(
      http.post('*/api/alerts/:id/notes', async ({ request }) => {
        api.writes.push(await request.json());
        return ok({
          id: 'n1',
          author: { id: 'me', name: 'me' },
          body: 'Blocked the IP',
          createdAt: '2026-12-12T09:20:00.000Z',
        });
      }),
    );
    renderPage(`/alerts?alert=${ID}`);
    const drawer = await screen.findByRole('dialog', { name: 'Alert' });
    await userEvent.type(
      await within(drawer).findByRole('textbox', { name: 'New note' }),
      '  Blocked the IP ',
    );
    await userEvent.click(within(drawer).getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(api.writes).toEqual([{ body: 'Blocked the IP' }]));
  });
});
