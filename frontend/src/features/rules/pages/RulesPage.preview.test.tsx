import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore, type Permission } from '@/features/auth';
import { RulesPage } from './RulesPage.tsx';
import { BUILTINS, CUSTOM_RULE, LOGIN_RULE } from '../test-fixtures.ts';
import type { IRule, IRulePreview } from '../types/rule.types.ts';

const T2: Permission[] = ['alerts.view', 'alerts.triage', 'rules.edit'];
const signInAs = (permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't2_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });

const PREVIEW: IRulePreview = {
  alertCount: 1200,
  eventCount: 3400,
  partial: false,
  period: { from: '2026-12-23T12:00:00.000Z', to: '2026-12-30T12:00:00.000Z' },
  samples: [
    {
      groupKey: 'root',
      firstSeen: '2026-12-30T09:00:00.000Z',
      lastSeen: '2026-12-30T09:05:00.000Z',
      eventCount: 4,
    },
    {
      groupKey: 'deploy',
      firstSeen: '2026-12-29T09:00:00.000Z',
      lastSeen: '2026-12-29T09:00:00.000Z',
      eventCount: 1,
    },
  ],
};
const EMPTY: IRulePreview = { ...PREVIEW, alertCount: 0, eventCount: 0, samples: [] };

const ok = (data: unknown) => HttpResponse.json({ statusCode: 200, message: 'ok', data });
const refuse = (status: number, message: string, code?: string, data: unknown = null) =>
  HttpResponse.json({ statusCode: status, message, code, data }, { status });

// Answers tests with `answer`, and records everything sent.
const mockApi = (answer: () => Response | Promise<Response>) => {
  const sent: { path: string; body: unknown }[] = [];
  const rules = [...BUILTINS, CUSTOM_RULE];
  const record = async (request: Request) =>
    sent.push({ path: new URL(request.url).pathname, body: await request.json() });
  server.use(
    http.get('*/api/rules', () => ok(rules)),
    http.get('*/api/rules/:id', ({ params }) => ok(rules.find((r) => r.id === params['id']))),
    http.post('*/api/rules/preview', async ({ request }) => {
      await record(request);
      return answer();
    }),
    http.post('*/api/rules', async ({ request }) => {
      await record(request);
      return ok(CUSTOM_RULE);
    }),
    http.put('*/api/rules/:id', async ({ request }) => {
      await record(request);
      return ok(CUSTOM_RULE);
    }),
  );
  return sent;
};

const user = userEvent.setup({ delay: null });
const testButton = () => screen.getByRole('button', { name: 'Test on last 7 days' });
const section = () => screen.getByRole('region', { name: 'Test this rule' });
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/rules" element={<RulesPage />} />
      </Routes>
    </MemoryRouter>,
  );
const openForm = async (rule: IRule = CUSTOM_RULE) => {
  renderAt(`/rules?rule=${rule.id}`);
  const edit = await screen.findByRole('button', { name: 'Edit' });
  await user.click(edit);
  await screen.findByRole('region', { name: 'Test this rule' }, { timeout: 5000 });
};
const runTest = async (answer: Response, rule?: IRule) => {
  const sent = mockApi(() => answer.clone());
  await openForm(rule);
  await user.click(testButton());
  return sent;
};

beforeEach(() => signInAs(T2));
afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

describe('testing a rule on the last 7 days', () => {
  it('tests a new rule without saving it', async () => {
    const sent = mockApi(() => ok(PREVIEW));
    renderAt('/rules?rule=new');
    await user.type(await screen.findByLabelText(/^Name/, {}, { timeout: 5000 }), 'Sudo');
    await user.type(screen.getByLabelText('Condition 1 value'), '5402');
    await user.type(screen.getByLabelText('Add a MITRE technique'), 'T1548.003');
    await user.click(testButton());
    expect(await screen.findByText(/would have raised about 1,200 alerts/)).toBeInTheDocument();
    expect(sent).toEqual([
      {
        path: '/api/rules/preview',
        body: {
          name: 'Sudo',
          description: null,
          type: 'threshold',
          source: 'events',
          conditions: [{ field: 'rule_id', op: 'equals', value: '5402' }],
          groupBy: 'src_ip',
          thresholdCount: 5,
          windowMinutes: 10,
          severity: 'medium',
          mitreIds: ['T1548.003'],
        },
      },
    ]);
  });

  it('tests an existing rule, with or without changes', async () => {
    const sent = await runTest(ok(PREVIEW));
    const result = await screen.findByText(/about 1,200 alerts/);
    expect(result).toBeInTheDocument();
    const shown = within(section());
    expect(shown.getByText('3,400 matching events.')).toBeInTheDocument();
    expect(shown.getByText('Latest 2 alerts')).toBeInTheDocument();
    expect(shown.getByText('root')).toBeInTheDocument();
    expect(shown.getByText('4 events')).toBeInTheDocument();
    expect(shown.getByText('1 event')).toBeInTheDocument();
    expect(shown.getByText(/An estimate/)).toBeInTheDocument();
    expect(shown.queryByText(/were checked|fewer than 7 days|not counted/)).not.toBeInTheDocument();

    const matches = screen.getByLabelText(/^Matches/);
    await user.clear(matches);
    await user.type(matches, '9');
    await user.click(testButton());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((s) => (s.body as IRule).thresholdCount)).toEqual([3, 9]);
    expect(sent.every((s) => s.path === '/api/rules/preview')).toBe(true);
  });

  it('clears the result when the form is edited', async () => {
    await runTest(ok(PREVIEW));
    expect(await screen.findByText(/about 1,200 alerts/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Severity'), 'high');
    expect(screen.queryByText(/about 1,200 alerts/)).not.toBeInTheDocument();
    expect(testButton()).toBeEnabled();
  });

  it('never shows an answer that comes after an edit', async () => {
    let answer: (response: Response) => void = () => {};
    const sent = mockApi(() => new Promise<Response>((resolve) => (answer = resolve)));
    await openForm();
    await user.click(testButton());
    expect(within(section()).getByRole('button', { name: 'Testing…' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Testing on the last 7 days…');
    await waitFor(() => expect(sent).toHaveLength(1));
    const late = answer;

    await user.selectOptions(screen.getByLabelText('Severity'), 'high');
    await user.click(testButton());
    await waitFor(() => expect(sent).toHaveLength(2));
    answer(ok({ ...PREVIEW, alertCount: 7 }));
    expect(await screen.findByText(/about 7 alerts/)).toBeInTheDocument();
    late(ok(PREVIEW));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText(/about 7 alerts/)).toBeInTheDocument();
  });

  it('says when nothing matched, and which events are left out', async () => {
    await runTest(ok(EMPTY));
    expect(await screen.findByText('This rule would have raised no alerts.')).toBeInTheDocument();
    expect(section()).toHaveTextContent('0 matching events.');
    expect(section()).toHaveTextContent('Events without a source user are not counted');
  });

  it('says when events matched but never reached the count', async () => {
    await runTest(ok({ ...EMPTY, eventCount: 12 }));
    expect(await screen.findByText(/12 matching events, but never enough/)).toBeInTheDocument();
    expect(section()).not.toHaveTextContent('not counted');
  });

  it('says when only the newest matches were checked', async () => {
    await runTest(
      ok({
        ...PREVIEW,
        partial: true,
        eventCount: 50000,
        period: { ...PREVIEW.period, from: '2026-12-29T12:00:00.000Z' },
      }),
    );
    expect(await screen.findByText('More than 50,000 matching events.')).toBeInTheDocument();
    expect(section()).toHaveTextContent('Only the newest 50,000 were checked');
    expect(section()).not.toHaveTextContent('fewer than 7 days');
  });

  it('says when fewer than 7 days are stored', async () => {
    await runTest(ok({ ...EMPTY, period: { ...EMPTY.period, from: '2026-12-28T12:00:00.000Z' } }));
    expect(await screen.findByText(/fewer than 7 days of events stored/)).toBeInTheDocument();
  });

  it.each([
    [422, 'Testing this rule took too long. Narrow the conditions and try again'],
    [429, 'Too many rule tests. Wait a minute and try again'],
  ])('shows why a test failed with %i, and can be tried again', async (status, message) => {
    await runTest(refuse(status, message));
    expect(await within(section()).findByRole('alert')).toHaveTextContent(message);
    expect(testButton()).toBeEnabled();
  });

  it('marks the fields that are missing, or that the server refuses', async () => {
    const sent = await runTest(
      refuse(400, 'Validation error', undefined, [
        { field: 'conditions.0.value', message: 'Not a Wazuh rule id' },
      ]),
    );
    expect(await screen.findByText('Not a Wazuh rule id')).toBeInTheDocument();
    expect(within(section()).getByRole('alert')).toHaveTextContent('Check the marked fields.');

    await user.clear(screen.getByLabelText(/^Name/));
    await user.click(testButton());
    expect(screen.getByText('Enter a name')).toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });

  it('is off for a built-in audit rule without audit.view, and says why', async () => {
    const sent = mockApi(() => ok(PREVIEW));
    await openForm(LOGIN_RULE);
    expect(testButton()).toBeDisabled();
    expect(section()).toHaveTextContent('needs permission to view that log');
    expect(sent).toEqual([]);
  });

  it('tests a built-in audit rule with audit.view', async () => {
    signInAs([...T2, 'audit.view']);
    await runTest(ok({ ...PREVIEW, alertCount: 1, eventCount: 1 }), LOGIN_RULE);
    expect(await screen.findByText(/about 1 alert\./)).toBeInTheDocument();
    expect(section()).toHaveTextContent('1 matching audit log entry.');
  });
});
