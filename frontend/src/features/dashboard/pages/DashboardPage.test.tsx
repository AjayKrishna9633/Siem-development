import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { useAuthStore, type Permission } from '@/features/auth';
import { server } from '@/test/server.ts';
import { DashboardPage } from './DashboardPage.tsx';
import { OVERVIEW_REFRESH_MS } from '../hooks/useAgentOverview.ts';
import type { IAgentOverview, IOverviewAgent, IOverviewPolicy } from '../types/dashboard.types.ts';

const policy = (policyId: string, score: number | null): IOverviewPolicy => ({
  policyId,
  policyName: policyId,
  passed: 1,
  failed: 1,
  notApplicable: 0,
  total: 2,
  score,
  scoreWeekAgo: null,
  lastScanAt: '2026-12-29T04:00:00.000Z',
});

const scored = (score: number | null, ...others: number[]): IOverviewAgent['sca'] => ({
  score,
  checkedAt: '2026-12-29T09:50:00.000Z',
  policies: [score, ...others].map((s, i) => policy(`cis_${i}`, s)),
});

const makeAgent = (overrides: Partial<IOverviewAgent> = {}): IOverviewAgent => ({
  wazuhId: '003',
  name: 'web-01',
  ip: '10.0.0.3',
  osName: 'Ubuntu',
  osPlatform: 'ubuntu',
  status: 'active',
  lastKeepAliveAt: '2026-12-29T09:59:00.000Z',
  openAlerts: { critical: 0, high: 2, medium: 33, low: 138 },
  events24h: 1758,
  sca: scored(41),
  ...overrides,
});

const makeOverview = (overrides: Partial<IAgentOverview> = {}): IAgentOverview => ({
  generatedAt: '2026-12-29T10:00:00.000Z',
  status: { active: 1, disconnected: 0, pending: 0, neverConnected: 0 },
  openAlerts: { critical: 0, high: 3, medium: 214, low: 808 },
  otherOpenAlerts: 0,
  listFull: false,
  agents: [makeAgent()],
  ...overrides,
});

let requests = 0;
const reply = (overview: IAgentOverview) =>
  server.use(
    http.get('*/api/agents/overview', () => {
      requests += 1;
      return HttpResponse.json({ statusCode: 200, message: 'ok', data: overview });
    }),
  );

const WAZUH_DOWN = "SIEMple can't reach the Wazuh manager.";
const fail = () =>
  server.use(
    http.get('*/api/agents/overview', () => {
      requests += 1;
      return HttpResponse.json(
        { statusCode: 503, data: null, message: WAZUH_DOWN },
        { status: 503 },
      );
    }),
  );

const signIn = (...extra: Permission[]) =>
  useAuthStore.setState({
    user: {
      id: 'me',
      email: 'me@example.com',
      username: 'me',
      role: 't1_analyst',
      permissions: ['agents.view', 'alerts.view', ...extra],
    },
    isAuthenticated: true,
    isLoading: false,
  });

const renderPage = () =>
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );

const rowOf = async (name: string) =>
  (await screen.findByRole('link', { name })).closest('tr') as HTMLElement;
const hrefOf = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

beforeEach(() => {
  requests = 0;
  signIn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  useAuthStore.setState({ user: null, isAuthenticated: false });
});

describe('DashboardPage', () => {
  it('shows the totals, and links those the Alerts page can show', async () => {
    reply(makeOverview());
    renderPage();
    expect(screen.getByText('LOADING AGENTS...')).toBeInTheDocument();

    await rowOf('web-01');
    expect(hrefOf('Agents active: 1 of 1')).toBe('/agents');
    expect(hrefOf('Open critical: 0')).toBe('/alerts?severity=critical&range=90d');
    expect(hrefOf('Open high: 3')).toBe('/alerts?severity=high&range=90d');
    expect(screen.getByText('1,022')).toBeInTheDocument();
    expect(screen.queryByText(/more open alert/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Only the first/)).not.toBeInTheDocument();
  });

  it('says which agents are not active', async () => {
    reply(makeOverview({ status: { active: 4, disconnected: 2, pending: 0, neverConnected: 1 } }));
    renderPage();
    expect(await screen.findByText('4 of 7')).toBeInTheDocument();
    expect(screen.getByText('2 disconnected, 1 never connected')).toBeInTheDocument();
  });

  it('links every number of an agent to its details', async () => {
    reply(makeOverview());
    renderPage();
    const row = await rowOf('web-01');

    expect(row).toHaveTextContent('Ubuntu');
    expect(row).toHaveTextContent('Active');
    expect(hrefOf('web-01')).toBe('/agents/003');
    expect(hrefOf('2 open high alerts on web-01')).toBe(
      '/alerts?agent=003&severity=high&range=90d',
    );
    expect(hrefOf('138 open low alerts on web-01')).toBe(
      '/alerts?agent=003&severity=low&range=90d',
    );
    expect(hrefOf('1758 events from web-01 in 24 hours')).toBe('/events?agent=003');
    expect(hrefOf('Configuration score of web-01: 41%')).toBe('/agents/003?tab=sca');
    expect(within(row).queryByRole('link', { name: /critical/ })).not.toBeInTheDocument();
  });

  it("keeps the API's order", async () => {
    reply(
      makeOverview({
        agents: [
          makeAgent({ wazuhId: '009', name: 'zeta' }),
          makeAgent({ wazuhId: '004', name: 'alpha' }),
        ],
      }),
    );
    renderPage();
    await rowOf('zeta');
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.querySelector('a')?.textContent);
    expect(names).toEqual(['zeta', 'alpha']);
  });

  it('colours the score by its band, and explains a missing one', async () => {
    reply(
      makeOverview({
        agents: [
          makeAgent({ wazuhId: '1', name: 'red', sca: scored(49) }),
          makeAgent({ wazuhId: '2', name: 'amber', sca: scored(50, 90, 70) }),
          makeAgent({ wazuhId: '3', name: 'green', sca: scored(80) }),
          makeAgent({ wazuhId: '4', name: 'zero', sca: scored(0) }),
          makeAgent({ wazuhId: '5', name: 'stale', sca: null }),
          makeAgent({ wazuhId: '6', name: 'unscored', sca: scored(null) }),
        ],
      }),
    );
    renderPage();
    await rowOf('red');
    expect(screen.getByText('49%')).toHaveClass('text-critical');
    expect(screen.getByText('50%')).toHaveClass('text-medium');
    expect(screen.getByText('80%')).toHaveClass('text-success');
    expect(screen.getByText('0%')).toHaveClass('text-critical');
    expect(await rowOf('amber')).toHaveTextContent('lowest of 3');
    expect(await rowOf('red')).not.toHaveTextContent('lowest of');
    expect(await rowOf('stale')).toHaveTextContent('No result in the last 2 hours');
    expect(await rowOf('unscored')).toHaveTextContent('No score');
  });

  it("shows how the lowest policy's own score changed in a week", async () => {
    const was = (name: string, score: number, scoreWeekAgo: number | null) =>
      makeAgent({
        wazuhId: name,
        name,
        sca: {
          score,
          checkedAt: '2026-12-29T09:50:00.000Z',
          // Another policy changed more; it isn't the one the score comes from.
          policies: [
            { ...policy('other', 95), scoreWeekAgo: 10 },
            { ...policy('cis', score), scoreWeekAgo },
          ],
        },
      });
    reply(
      makeOverview({
        agents: [
          was('worse', 41, 49),
          was('better', 60, 57),
          was('same', 50, 50),
          was('new', 50, null),
        ],
      }),
    );
    renderPage();
    expect(await rowOf('worse')).toHaveTextContent('down 8 in 7 days');
    expect(await rowOf('better')).toHaveTextContent('up 3 in 7 days');
    expect(await rowOf('same')).not.toHaveTextContent('in 7 days');
    expect(await rowOf('new')).not.toHaveTextContent('in 7 days');
  });

  it('explains the alerts that no row shows, and a full list', async () => {
    reply(makeOverview({ otherOpenAlerts: 36, listFull: true }));
    renderPage();
    expect(await screen.findByText(/^36 more open alerts are not on a listed agent/)).toBeVisible();
    expect(screen.getByText(/^Only the first 1 agents are shown/)).toBeVisible();
  });

  it('offers Add agent only to those who may, and keeps the alert totals', async () => {
    reply(makeOverview({ agents: [] }));
    const { unmount } = renderPage();
    expect(await screen.findByText('No agents yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add agent' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open high: 3' })).toBeInTheDocument();
    unmount();

    signIn('agents.manage');
    renderPage();
    expect(await screen.findByRole('button', { name: 'Add agent' })).toBeInTheDocument();
  });

  it('explains a failed first load, links to Alerts and can try again', async () => {
    fail();
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(WAZUH_DOWN);
    expect(hrefOf('Go to Alerts')).toBe('/alerts');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    reply(makeOverview());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await rowOf('web-01');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the old numbers when a refresh fails', async () => {
    reply(makeOverview());
    renderPage();
    await rowOf('web-01');
    fail();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't refresh, so these numbers are from");
    expect(alert).toHaveTextContent(WAZUH_DOWN);
    expect(screen.getByRole('link', { name: 'web-01' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open high: 3' })).toBeInTheDocument();
  });

  it('refreshes every minute, but not in a hidden tab, and at once when it is shown', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    reply(makeOverview());
    renderPage();
    await rowOf('web-01');
    expect(requests).toBe(1);

    act(() => void vi.advanceTimersByTime(OVERVIEW_REFRESH_MS));
    await waitFor(() => expect(requests).toBe(2));

    visibility.mockReturnValue('hidden');
    act(() => void vi.advanceTimersByTime(3 * OVERVIEW_REFRESH_MS));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toBe(2);

    visibility.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(requests).toBe(3));
  });
});
