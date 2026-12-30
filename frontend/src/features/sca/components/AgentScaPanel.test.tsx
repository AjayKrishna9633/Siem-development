import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { signInAs } from '@/features/agents/test-fixtures.ts';
import type { AgentStatus } from '@/features/agents';
import { AgentScaPanel } from './AgentScaPanel.tsx';
import { makeCheck, makePolicy } from '../test-fixtures.ts';
import type {
  IScaCheck,
  IScaPolicy,
  IScaScoreHistory,
  IScaScorePoint,
} from '../types/sca.types.ts';

// The real one loads the chart library, too slow for a test's wait, and jsdom has no layout to draw in.
vi.mock('./ScoreChart.tsx', () => ({
  ScoreChart: ({ rows }: { rows: unknown[] }) => <p>chart of {rows.length} rows</p>,
}));

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const UBUNTU = makePolicy();
const OTHER = makePolicy({
  policyId: 'cis_other',
  name: 'Another benchmark',
  passed: 10,
  failed: 2,
  notApplicable: 0,
  total: 12,
  score: 83,
});

const CHECKS: IScaCheck[] = [
  makeCheck(100, { title: 'Ensure SSH root login is disabled.', result: 'failed' }),
  makeCheck(101, { title: 'Ensure cron is enabled.', result: 'passed', compliance: [] }),
  makeCheck(102, {
    title: 'Ensure GDM is configured.',
    result: 'not_applicable',
    reason: "Could not open dir '/etc/dconf'",
  }),
];

interface IServe {
  policies?: IScaPolicy[] | 'error';
  checks?: IScaCheck[];
  total?: number;
  checksStatus?: number;
  // By policy. A number is an error status.
  history?: Record<string, IScaScoreHistory | number>;
}

// A fake agent 001: its policies and, per policy, a filtered and paged list of checks.
const serve = (opts: IServe = {}) => {
  const state = {
    checkRequests: [] as URL[],
    historyRequests: [] as string[],
    policyRequests: 0,
    failPolicies: opts.policies === 'error',
  };
  server.use(
    http.get('*/api/agents/001/sca', () => {
      state.policyRequests++;
      if (state.failPolicies) {
        return HttpResponse.json({ message: 'Wazuh is down' }, { status: 503 });
      }
      return ok(Array.isArray(opts.policies) ? opts.policies : [UBUNTU]);
    }),
    http.get('*/api/agents/001/sca/:policyId/history', ({ request, params }) => {
      const policyId = String(params.policyId);
      state.historyRequests.push(`${policyId} ${new URL(request.url).searchParams.get('days')}`);
      const history = opts.history?.[policyId] ?? { points: [], checkedAt: null };
      return typeof history === 'number'
        ? HttpResponse.json({ message: 'Database is down' }, { status: history })
        : ok(history);
    }),
    http.get('*/api/agents/001/sca/:policyId/checks', ({ request, params }) => {
      const url = new URL(request.url);
      state.checkRequests.push(url);
      if (opts.checksStatus) {
        return HttpResponse.json({ message: 'Wazuh is down' }, { status: opts.checksStatus });
      }
      const q = url.searchParams;
      const all = opts.checks ?? CHECKS;
      const items = all
        .filter((c) => !q.get('result') || c.result === q.get('result'))
        .filter(
          (c) => !q.get('search') || c.title.toLowerCase().includes(q.get('search')!.toLowerCase()),
        )
        .filter((c) => !q.get('id') || c.id === Number(q.get('id')))
        .map((c) => ({ ...c, policyId: String(params.policyId) }));
      return ok({
        items,
        total: opts.total ?? items.length,
        limit: Number(q.get('limit')),
        offset: Number(q.get('offset')),
      });
    }),
  );
  return state;
};

const Where: React.FC = () => {
  const loc = useLocation();
  return <p data-testid="where">{`${loc.pathname}${loc.search}`}</p>;
};

const renderPanel = (url = '/agents/001?tab=sca', status: AgentStatus = 'active') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <AgentScaPanel agentId="001" agentStatus={status} />
      <Where />
    </MemoryRouter>,
  );

const where = () => screen.getByTestId('where').textContent;

describe('AgentScaPanel', () => {
  it('shows the policy card and the checks', async () => {
    signInAs('t1_analyst');
    serve();
    renderPanel();

    expect(await screen.findByRole('heading', { name: UBUNTU.name })).toBeInTheDocument();
    const score = screen.getByRole('group', { name: 'Score' });
    expect(score).toHaveTextContent('50%');
    expect(screen.getByText('Passed', { selector: 'span' })).toBeInTheDocument();
    for (const n of ['113', '53', '279']) expect(screen.getAllByText(n).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Score is passed ÷ \(passed \+ failed\) = 113 ÷ 226/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Benchmark' })).toHaveAttribute(
      'href',
      'https://www.cisecurity.org/cis-benchmarks/',
    );

    // The table is there before its checks, which come from a second request.
    const table = await screen.findByRole('table', { name: 'Checks' });
    expect(
      await within(table).findByText('Ensure SSH root login is disabled.'),
    ).toBeInTheDocument();
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]!).getByText('Failed')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('5.1.1')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('+1')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Passed')).toBeInTheDocument();
    expect(within(rows[3]!).getByText('N/A')).toBeInTheDocument();
  });

  it('colors the score by Wazuh bands: under 50, 50 to 79, 80 and up', async () => {
    signInAs('t1_analyst');
    for (const [score, cls] of [
      [49, 'text-critical'],
      [50, 'text-medium'],
      [80, 'text-success'],
    ] as const) {
      serve({ policies: [makePolicy({ score })] });
      const { unmount } = renderPanel();
      const group = await screen.findByRole('group', { name: 'Score' });
      expect(group.querySelector(`p.${cls}`)).not.toBeNull();
      unmount();
    }
  });

  it('asks for a result when a filter chip is pressed, and shows the policy counts on them', async () => {
    signInAs('t1_analyst');
    const api = serve();
    renderPanel();
    await screen.findByText('Ensure cron is enabled.');
    const filter = screen.getByRole('group', { name: 'Filter by result' });
    expect(within(filter).getByRole('button', { name: /^All 279/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(filter).getByRole('button', { name: /^Failed 113/ })).toBeInTheDocument();
    expect(within(filter).getByRole('button', { name: /^N\/A 53/ })).toBeInTheDocument();

    await userEvent.click(within(filter).getByRole('button', { name: /^Failed/ }));
    await waitFor(() =>
      expect(api.checkRequests.at(-1)?.searchParams.get('result')).toBe('failed'),
    );
    expect(await screen.findByText('Ensure SSH root login is disabled.')).toBeInTheDocument();
    expect(screen.queryByText('Ensure cron is enabled.')).not.toBeInTheDocument();

    await userEvent.click(within(filter).getByRole('button', { name: /^N\/A/ }));
    await waitFor(() =>
      expect(api.checkRequests.at(-1)?.searchParams.get('result')).toBe('not_applicable'),
    );
    await userEvent.click(within(filter).getByRole('button', { name: /^All/ }));
    await waitFor(() => expect(api.checkRequests.at(-1)?.searchParams.has('result')).toBe(false));
  });

  it('searches on the server after a pause, and never sends a search the API would refuse', async () => {
    signInAs('t1_analyst');
    const api = serve();
    renderPanel();
    await screen.findByText('Ensure cron is enabled.');
    const before = api.checkRequests.length;

    await userEvent.type(screen.getByPlaceholderText('Search checks...'), 'ssh');
    // Typed in a burst: one request, with the whole text.
    await waitFor(() => expect(api.checkRequests.at(-1)?.searchParams.get('search')).toBe('ssh'));
    expect(
      api.checkRequests.slice(before).every((u) => u.searchParams.get('search') === 'ssh'),
    ).toBe(true);
    expect(await screen.findByText('Ensure SSH root login is disabled.')).toBeInTheDocument();
    expect(screen.queryByText('Ensure cron is enabled.')).not.toBeInTheDocument();

    const box = screen.getByPlaceholderText('Search checks...');
    await userEvent.clear(box);
    await userEvent.type(box, '-etc');
    expect(await screen.findByRole('alert')).toHaveTextContent(/hyphen/);
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(api.checkRequests.every((u) => !u.searchParams.get('search')?.startsWith('-'))).toBe(
      true,
    );
  });

  it('pages on the server', async () => {
    signInAs('t1_analyst');
    const api = serve({ total: 120 });
    renderPanel();
    expect(await screen.findByText('1-3 of 120')).toBeInTheDocument();
    expect(api.checkRequests.at(-1)?.searchParams.get('limit')).toBe('50');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(api.checkRequests.at(-1)?.searchParams.get('offset')).toBe('50'));
  });

  it('says there are no results yet for an agent that has not scanned', async () => {
    signInAs('t1_analyst');
    const api = serve({ policies: [] });
    renderPanel();
    expect(await screen.findByText('No assessment results yet')).toBeInTheDocument();
    expect(screen.getByText(/runs when the agent starts, then every 12 hours/)).toBeInTheDocument();
    expect(api.checkRequests).toHaveLength(0);
  });

  it('shows an error with Try again when the policies cannot be read', async () => {
    signInAs('t1_analyst');
    const api = serve({ policies: 'error' });
    renderPanel();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Wazuh is down|configuration assessment/i,
    );
    api.failPolicies = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: UBUNTU.name })).toBeInTheDocument();
  });

  it('shows an error with Try again when the checks cannot be read', async () => {
    signInAs('t1_analyst');
    serve({ checksStatus: 503 });
    renderPanel();
    await screen.findByRole('heading', { name: UBUNTU.name });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says when nothing matches the filters, and when a policy has no checks', async () => {
    signInAs('t1_analyst');
    serve({ checks: [] });
    renderPanel();
    expect(await screen.findByText('This policy has no checks.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Failed/ }));
    expect(await screen.findByText('No checks match these filters')).toBeInTheDocument();
  });

  it('keeps showing the last results of a disconnected or pending agent, with a note', async () => {
    signInAs('t1_analyst');
    serve();
    const { unmount } = renderPanel('/agents/001?tab=sca', 'disconnected');
    expect(await screen.findByRole('status')).toHaveTextContent(
      /This agent is disconnected\. These are the results of its last scan/,
    );
    expect(await screen.findByText('Ensure cron is enabled.')).toBeInTheDocument();
    unmount();
    renderPanel('/agents/001?tab=sca', 'pending');
    expect(await screen.findByRole('status')).toHaveTextContent(/This agent is pending/);
  });

  it('has no stale note for an active agent', async () => {
    signInAs('t1_analyst');
    serve();
    renderPanel();
    await screen.findByText('Ensure cron is enabled.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('switches policy, keeps it in the URL next to the tab, and starts that policy afresh', async () => {
    signInAs('t1_analyst');
    const api = serve({ policies: [UBUNTU, OTHER] });
    renderPanel();
    await screen.findByRole('heading', { name: UBUNTU.name });
    await waitFor(() =>
      expect(api.checkRequests.at(-1)?.pathname).toBe('/api/agents/001/sca/cis_ubuntu24-04/checks'),
    );

    await userEvent.click(screen.getByRole('button', { name: /^Failed/ }));
    await waitFor(() =>
      expect(api.checkRequests.at(-1)?.searchParams.get('result')).toBe('failed'),
    );

    await userEvent.selectOptions(screen.getByLabelText('Policy'), 'cis_other');
    expect(await screen.findByRole('heading', { name: 'Another benchmark' })).toBeInTheDocument();
    expect(where()).toBe('/agents/001?tab=sca&policy=cis_other');
    await waitFor(() =>
      expect(api.checkRequests.at(-1)?.pathname).toBe('/api/agents/001/sca/cis_other/checks'),
    );
    // The filter did not follow to the other policy.
    expect(api.checkRequests.at(-1)?.searchParams.has('result')).toBe(false);
  });

  it('opens the policy named in the URL, and the first one when the name is unknown', async () => {
    signInAs('t1_analyst');
    serve({ policies: [UBUNTU, OTHER] });
    const { unmount } = renderPanel('/agents/001?tab=sca&policy=cis_other');
    expect(await screen.findByRole('heading', { name: 'Another benchmark' })).toBeInTheDocument();
    unmount();
    renderPanel('/agents/001?tab=sca&policy=nope');
    expect(await screen.findByRole('heading', { name: UBUNTU.name })).toBeInTheDocument();
  });

  it('has no policy switcher with one policy', async () => {
    signInAs('t1_analyst');
    serve();
    renderPanel();
    await screen.findByRole('heading', { name: UBUNTU.name });
    expect(screen.queryByLabelText('Policy')).not.toBeInTheDocument();
  });

  it('opens a check in a drawer from a click or the keyboard, and puts it in the URL', async () => {
    signInAs('t1_analyst');
    serve();
    renderPanel();
    await userEvent.click(await screen.findByText('Ensure SSH root login is disabled.'));
    const dialog = await screen.findByRole('dialog', { name: 'Check' });
    expect(within(dialog).getByText('Check 100')).toBeInTheDocument();
    expect(where()).toContain('check=100');

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(where()).toBe('/agents/001?tab=sca');

    const row = screen.getByText('Ensure cron is enabled.').closest('tr') as HTMLElement;
    row.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Check' })).toHaveTextContent('Check 101');
  });

  it('reopens a linked check that is on the page, without another request', async () => {
    signInAs('t1_analyst');
    const api = serve();
    renderPanel('/agents/001?tab=sca&check=102');
    const dialog = await screen.findByRole('dialog', { name: 'Check' });
    await waitFor(() => expect(dialog).toHaveTextContent("Could not open dir '/etc/dconf'"));
    await waitFor(() => expect(screen.getByText('Ensure cron is enabled.')).toBeInTheDocument());
    expect(api.checkRequests.every((u) => !u.searchParams.has('id'))).toBe(true);
  });

  it('fetches a linked check that is not on the page by its id', async () => {
    signInAs('t1_analyst');
    const far = makeCheck(9000, { title: 'Ensure a far away setting.' });
    const api = serve({ checks: [...CHECKS, far], total: 400 });
    // The first page only has the first three.
    server.use(
      http.get('*/api/agents/001/sca/:policyId/checks', ({ request }) => {
        const q = new URL(request.url).searchParams;
        api.checkRequests.push(new URL(request.url));
        const items = q.get('id') ? [far] : CHECKS;
        return ok({ items, total: 400, limit: 50, offset: 0 });
      }),
    );
    renderPanel('/agents/001?tab=sca&check=9000');
    const dialog = await screen.findByRole('dialog', { name: 'Check' });
    await waitFor(() => expect(dialog).toHaveTextContent('Ensure a far away setting.'));
    expect(api.checkRequests.some((u) => u.searchParams.get('id') === '9000')).toBe(true);
  });

  it('shows "could not be found" for a linked check that does not exist, and ignores a bad id', async () => {
    signInAs('t1_analyst');
    const api = serve();
    const { unmount } = renderPanel('/agents/001?tab=sca&check=424242');
    expect(await screen.findByText('This check could not be found.')).toBeInTheDocument();
    unmount();
    renderPanel('/agents/001?tab=sca&check=abc');
    await screen.findByText('Ensure cron is enabled.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.checkRequests.every((u) => u.searchParams.get('id') !== 'abc')).toBe(true);
  });
});

describe('score over time', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const scan = (days: number, score: number): IScaScorePoint => ({
    scanAt: daysAgo(days),
    score,
    passed: score,
    failed: 100 - score,
    notApplicable: 0,
    total: 100,
  });
  const history = (...points: IScaScorePoint[]): IScaScoreHistory => ({
    points,
    checkedAt: daysAgo(0),
  });
  const section = () => screen.findByRole('region', { name: 'Score over time' });

  it('sums up the chart, and loads another range', async () => {
    const state = serve({ history: { [UBUNTU.policyId]: history(scan(80, 41), scan(2, 50)) } });
    renderPanel();
    const region = await section();
    expect(await within(region).findByText(/^From 41% on .* to 50% on /)).toBeInTheDocument();
    // Two scans, and the last one held until today.
    expect(await within(region).findByText('chart of 3 rows')).toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: '1y' }));
    await waitFor(() =>
      expect(state.historyRequests).toEqual([`${UBUNTU.policyId} 90`, `${UBUNTU.policyId} 365`]),
    );
  });

  it.each([
    ['nothing saved', history(), /^No scores saved for this policy yet/],
    ['one day', history(scan(1, 50)), /^Scans from only one day so far/],
    ['only an older scan', history(scan(200, 50)), /^No new scan in this time.* gave 50%/],
  ])('says so with %s', async (_, value, text) => {
    serve({ history: { [UBUNTU.policyId]: value } });
    renderPanel();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Score chart' })).not.toBeInTheDocument();
  });

  it('keeps the checks working when it fails, and can try again', async () => {
    const state = serve({ history: { [UBUNTU.policyId]: 500 } });
    renderPanel();
    const region = await section();
    expect(await within(region).findByRole('alert')).toHaveTextContent('Database is down');
    expect(await screen.findByText('Ensure cron is enabled.')).toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(state.historyRequests).toHaveLength(2));
  });

  it("follows the chosen policy, without showing the other one's scores", async () => {
    serve({
      policies: [UBUNTU, OTHER],
      history: {
        [UBUNTU.policyId]: history(scan(9, 50), scan(2, 50)),
        [OTHER.policyId]: history(scan(9, 83), scan(2, 83)),
      },
    });
    renderPanel();
    expect(await screen.findByText(/^50% in every scan since/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Policy'), OTHER.policyId);
    expect(screen.queryByText(/^50% in every scan since/)).not.toBeInTheDocument();
    expect(await screen.findByText(/^83% in every scan since/)).toBeInTheDocument();
  });
});
