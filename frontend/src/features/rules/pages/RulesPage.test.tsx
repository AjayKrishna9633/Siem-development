import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore, type Permission } from '@/features/auth';
import { RulesPage } from './RulesPage.tsx';
import { BUILTINS, CUSTOM_RULE, SSH_RULE } from '../test-fixtures.ts';
import type { IRule } from '../types/rule.types.ts';

const T1: Permission[] = ['alerts.view', 'alerts.triage'];
const T2: Permission[] = [...T1, 'rules.edit'];

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });
const fail = (status: number, code: string, message: string) =>
  HttpResponse.json({ statusCode: status, message, code, data: null }, { status });

const signInAs = (permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't1_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });

const mockApi = (rules: IRule[] = BUILTINS) => {
  const state = { rules };
  server.use(
    http.get('*/api/rules', ({ request }) => {
      const archived = new URL(request.url).searchParams.get('archived') === 'true';
      return ok(state.rules.filter((r) => (r.archivedAt !== null) === archived));
    }),
    http.get('*/api/rules/:id', ({ params }) => {
      const rule = state.rules.find((r) => r.id === params['id']);
      return rule ? ok(rule) : fail(404, 'RULE_NOT_FOUND', 'This detection rule does not exist');
    }),
  );
  return state;
};

const Location = () => <output data-testid="url">{useLocation().search}</output>;
const renderPage = (path = '/rules') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Location />
      <Routes>
        <Route path="/rules" element={<RulesPage />} />
      </Routes>
    </MemoryRouter>,
  );

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr')!;
const ARCHIVED: IRule = {
  ...CUSTOM_RULE,
  enabled: false,
  archivedAt: '2026-12-20T10:00:00.000Z',
};

beforeEach(() => signInAs(T1));
afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

describe('the rules list', () => {
  it('shows loading, then each rule and how many there are', async () => {
    mockApi();
    renderPage();
    expect(screen.getByText('Loading rules…')).toBeInTheDocument();
    const row = await rowOf('SSH password guessing');
    expect(row).toHaveTextContent('Built-in');
    expect(row).toHaveTextContent('5 in 10 min, by source IP');
    expect(row).toHaveTextContent('T1110');
    expect(within(row).getByText('On')).toBeInTheDocument();
    expect(within(await rowOf('Windows password guessing')).getByText('Off')).toBeInTheDocument();
    expect(await rowOf('SIEMple login guessing')).toHaveTextContent('Audit log');
    expect(screen.getByText('4 of 100 rules')).toBeInTheDocument();
  });

  it('offers to try again when loading fails', async () => {
    server.use(http.get('*/api/rules', () => fail(500, 'X', 'Broken')));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Broken');
    mockApi();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('SSH password guessing')).toBeInTheDocument();
  });

  it('keeps archived rules on their own tab', async () => {
    const state = mockApi();
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'archived' }));
    expect(await screen.findByText('No archived rules.')).toBeInTheDocument();
    expect(screen.getByTestId('url')).toHaveTextContent('?tab=archived');

    state.rules = [...BUILTINS, ARCHIVED];
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(within(await rowOf('Sudo to root')).getByText('Archived')).toBeInTheDocument();
    expect(screen.queryByText('SSH password guessing')).not.toBeInTheDocument();
    expect(screen.getByText('4 of 100 rules')).toBeInTheDocument();
  });
});

describe('the rule drawer', () => {
  it('opens from the keyboard, keeps the rule in the URL and closes', async () => {
    mockApi();
    renderPage();
    (await rowOf('SSH password guessing')).focus();
    await userEvent.keyboard('{Enter}');
    const drawer = await screen.findByRole('dialog', { name: 'Detection rule' });
    expect(await within(drawer).findByText(/Raise a high alert when 5 events/)).toBeVisible();
    expect(screen.getByTestId('url')).toHaveTextContent(`?rule=${SSH_RULE.id}`);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('url')).toBeEmptyDOMElement();
  });

  it('opens an archived rule from a link, on the active tab', async () => {
    mockApi([...BUILTINS, ARCHIVED]);
    renderPage(`/rules?rule=${ARCHIVED.id}`);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText(/It raises no new alerts/)).toBeInTheDocument();
    expect(await screen.findByText('SSH password guessing')).toBeInTheDocument();
  });

  it("links to the rule's alerts, but not from the 24-hour number", async () => {
    mockApi([{ ...SSH_RULE, recentAlerts: 7 }]);
    renderPage(`/rules?rule=${SSH_RULE.id}`);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByRole('link', { name: 'View alerts' })).toHaveAttribute(
      'href',
      `/alerts?rule=${SSH_RULE.id}&status=all&range=90d`,
    );
    expect(within(drawer).getByText('7').closest('a')).toBeNull();
  });

  it('says so when the linked rule does not exist, and still lists the others', async () => {
    mockApi();
    renderPage(`/rules?rule=${CUSTOM_RULE.id}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This detection rule does not exist',
    );
    expect(await screen.findByText('SSH password guessing')).toBeInTheDocument();
  });

  it('shows everyone that a rule fails, and why only when the server says so', async () => {
    const failing = { ...SSH_RULE, failing: true };
    const state = mockApi([failing]);
    const first = renderPage(`/rules?rule=${SSH_RULE.id}`);
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('Tell a Tier 2 analyst or an administrator.');
    const table = await screen.findByRole('table', { hidden: true });
    await waitFor(() => expect(table).toHaveTextContent('Failing'));
    first.unmount();

    signInAs(T2);
    state.rules = [{ ...failing, lastError: 'canceling statement due to statement timeout' }];
    renderPage(`/rules?rule=${SSH_RULE.id}`);
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent('canceling statement due to statement timeout');
    expect(reason).toHaveTextContent('skips the events');
    expect(reason).not.toHaveTextContent('Tell a Tier 2');
  });
});
