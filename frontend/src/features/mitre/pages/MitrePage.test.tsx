import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { MitrePage } from '@/features/mitre';
import type { IRuleCoverage, ITechniqueCounts } from '../types/mitre.types.ts';

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const COUNTS: ITechniqueCounts = {
  total: 40,
  untagged: 25,
  techniques: [
    {
      id: 'T1043',
      count: 2,
      severities: { low: 2, medium: 0, high: 0, critical: 0 },
      subTechniques: [],
    },
    {
      id: 'T1098',
      count: 1,
      severities: { low: 0, medium: 1, high: 0, critical: 0 },
      subTechniques: [],
    },
    {
      id: 'T1110',
      count: 12,
      severities: { low: 0, medium: 3, high: 9, critical: 0 },
      subTechniques: [{ id: 'T1110.001', count: 7 }],
    },
  ],
};
const NONE: ITechniqueCounts = { total: 0, untagged: 0, techniques: [] };
const BRUTE = 'Brute Force, T1110: 12 alerts, worst severity high';

const COVERAGE: IRuleCoverage = {
  alertLevel: 10,
  wazuhAvailable: true,
  techniques: [
    {
      id: 'T1003',
      rules: [{ id: 'r2', name: 'LSASS access', enabled: false }],
      wazuh: { alerting: 0, eventsOnly: 0 },
    },
    { id: 'T1040', rules: [], wazuh: { alerting: 0, eventsOnly: 1 } },
    {
      id: 'T1110',
      rules: [{ id: 'r1', name: 'SSH password guessing', enabled: true }],
      wazuh: { alerting: 75, eventsOnly: 22 },
    },
  ],
};
const WAZUH_DOWN: IRuleCoverage = {
  ...COVERAGE,
  wazuhAvailable: false,
  techniques: COVERAGE.techniques
    .filter(({ rules }) => rules.length > 0)
    .map((technique) => ({ ...technique, wazuh: null })),
};

const mockApi = (counts: ITechniqueCounts = COUNTS) => {
  const state = {
    counts,
    coverage: COVERAGE,
    failing: false,
    rulesFailing: false,
    requests: [] as URLSearchParams[],
  };
  server.use(
    http.get('*/api/alerts/mitre', ({ request }) => {
      state.requests.push(new URL(request.url).searchParams);
      return state.failing
        ? HttpResponse.json({ statusCode: 500, message: 'Something broke' }, { status: 500 })
        : ok(state.counts);
    }),
    http.get('*/api/rules/mitre', () =>
      state.rulesFailing
        ? HttpResponse.json({ statusCode: 500, message: 'Rules broke' }, { status: 500 })
        : ok(state.coverage),
    ),
    http.get('*/api/agents', () => ok([])),
  );
  return state;
};

const Location = () => {
  const { pathname, search } = useLocation();
  return <output aria-label="location">{pathname + search}</output>;
};
const location = () => screen.getByLabelText('location').textContent;

const renderPage = (url = '/mitre') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/mitre" element={<MitrePage />} />
        <Route path="/alerts" element={<p>Alerts page</p>} />
        <Route path="/rules" element={<p>Rules page</p>} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );

const tile = (label: string) => screen.getByText(label).parentElement;

describe('MitrePage', () => {
  it('shows the techniques of open alerts in their tactics', async () => {
    const api = mockApi();
    renderPage();
    expect(screen.getByRole('status', { name: 'Loading the matrix' })).toBeInTheDocument();

    expect(await screen.findByRole('button', { name: BRUTE })).toBeInTheDocument();
    expect(tile('Alerts')).toHaveTextContent('40');
    expect(tile('With a technique')).toHaveTextContent('15');
    expect(tile('No technique')).toHaveTextContent('25');
    expect(tile('Techniques seen')).toHaveTextContent('2 of 227');

    const persistence = screen.getByRole('region', { name: 'Persistence' });
    expect(within(persistence).getByText('1 technique')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Account Manipulation/ })).toHaveLength(2);
    expect(screen.queryByRole('region', { name: 'Impact' })).not.toBeInTheDocument();
    expect(screen.getByText(/^No alerts in: Reconnaissance, .*Impact\.$/)).toBeInTheDocument();
    expect(screen.queryByText('Data Encrypted for Impact')).not.toBeInTheDocument();

    const other = screen.getByRole('region', { name: 'Other techniques' });
    expect(within(other).getByRole('button', { name: /T1043: 2 alerts/ })).toBeInTheDocument();

    const params = api.requests.at(-1);
    expect(params?.has('status')).toBe(false);
    expect(params?.has('to')).toBe(false);
    const days = (Date.now() - Date.parse(params?.get('from') ?? '')) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });

  it('shows every technique on request, and keeps that in the URL', async () => {
    mockApi();
    renderPage();
    await screen.findByRole('button', { name: BRUTE });
    await userEvent.click(screen.getByRole('button', { name: 'All techniques' }));
    const impact = screen.getByRole('region', { name: 'Impact' });
    expect(within(impact).getByText('No alerts')).toBeInTheDocument();
    expect(within(impact).getByText('Data Encrypted for Impact')).toBeInTheDocument();
    expect(screen.queryByText(/^No alerts in:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Data Encrypted/ })).not.toBeInTheDocument();
    expect(location()).toBe('/mitre?view=all');
  });

  it('asks again when a filter changes, and clears them', async () => {
    const api = mockApi();
    renderPage('/mitre?agent=001');
    await screen.findByRole('button', { name: BRUTE });
    expect(api.requests.at(-1)?.get('agentId')).toBe('001');

    await userEvent.selectOptions(screen.getByLabelText('Status:'), 'All statuses');
    await userEvent.selectOptions(screen.getByLabelText('Severity:'), 'High');
    await userEvent.click(screen.getByRole('button', { name: '7d' }));
    expect(location()).toBe('/mitre?status=all&severity=high&agent=001&range=7d');
    await waitFor(() => expect(api.requests.at(-1)?.get('severity')).toBe('high'));
    expect(api.requests.at(-1)?.get('status')).toContain('false_positive');

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(location()).toBe('/mitre');
  });

  it('opens a technique and leads to its alerts with the same filters', async () => {
    mockApi();
    renderPage('/mitre?severity=high');
    const cell = await screen.findByRole('button', { name: BRUTE });
    cell.focus();
    await userEvent.keyboard('{Enter}');

    const drawer = screen.getByRole('dialog', { name: 'Technique details' });
    expect(location()).toBe('/mitre?severity=high&technique=T1110');
    expect(within(drawer).getByRole('heading', { name: 'Brute Force' })).toBeInTheDocument();
    expect(within(drawer).getByText('Credential Access')).toBeInTheDocument();
    expect(within(drawer).getByText('9 high')).toBeInTheDocument();
    expect(within(drawer).queryByText(/critical/)).not.toBeInTheDocument();
    expect(within(drawer).getByText('Password Guessing')).toBeInTheDocument();
    expect(
      within(drawer).getByRole('link', { name: 'Show 7 alerts for T1110.001' }),
    ).toHaveAttribute('href', '/alerts?severity=high&technique=T1110.001');
    expect(within(drawer).getByRole('link', { name: /MITRE/ })).toHaveAttribute(
      'href',
      'https://attack.mitre.org/techniques/T1110/',
    );

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell).toHaveFocus();

    await userEvent.click(cell);
    await userEvent.click(screen.getByRole('link', { name: 'Show these 12 alerts' }));
    expect(location()).toBe('/alerts?severity=high&technique=T1110');
  });

  it('opens a technique from the URL, also without alerts, and ignores one it does not know', async () => {
    mockApi();
    const first = renderPage('/mitre?technique=T1486');
    const drawer = await screen.findByRole('dialog');
    expect(
      await within(drawer).findByText('No open alerts in the last 30 days.'),
    ).toBeInTheDocument();
    expect(within(drawer).queryByRole('link', { name: /Show/ })).not.toBeInTheDocument();
    first.unmount();

    renderPage('/mitre?technique=T8888');
    await screen.findByRole('button', { name: BRUTE });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['/mitre', NONE, 'No open alerts in the last 30 days.'],
    ['/mitre?severity=low', NONE, 'No alerts match these filters.'],
    [
      '/mitre',
      { ...NONE, total: 40, untagged: 40 },
      'None of these 40 alerts has a MITRE technique.',
    ],
  ])('explains an empty matrix at %s', async (url, counts, text) => {
    mockApi(counts);
    renderPage(url);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'MITRE ATT&CK matrix' })).not.toBeInTheDocument();
  });

  it('shows an error with a way to try again', async () => {
    const api = mockApi();
    api.failing = true;
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(tile('Alerts')).toHaveTextContent('—');
    api.failing = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: BRUTE })).toBeInTheDocument();
  });
});

describe('MitrePage rules view', () => {
  it('shows in words what the rules can do, without the alert filters, and keeps those', async () => {
    mockApi();
    renderPage('/mitre?severity=high');
    await screen.findByRole('button', { name: BRUTE });
    await userEvent.click(screen.getByRole('button', { name: 'Rules' }));
    expect(location()).toBe('/mitre?severity=high&view=rules');

    const credentials = await screen.findByRole('region', { name: 'Credential Access' });
    const names = within(credentials)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toHaveLength(18);
    expect(names.slice(0, 3)).toEqual([
      'Brute Force, T1110: Raises alerts',
      'Network Sniffing, T1040: Events only',
      'OS Credential Dumping, T1003: No rule',
    ]);
    expect(within(credentials).getByText('1 of 18 can alert')).toBeInTheDocument();
    expect(tile('Alert level')).toHaveTextContent('10');
    expect(screen.queryByLabelText('Severity:')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'With alerts' }));
    expect(screen.getByLabelText('Severity:')).toHaveDisplayValue('High');
  });

  it('names the rules of a technique in every view, and leads to them', async () => {
    mockApi();
    const first = renderPage('/mitre?view=rules&technique=T1003');
    const section = await screen.findByRole('region', { name: /^Rules/ });
    expect(await within(section).findByText('No rule')).toBeInTheDocument();
    expect(within(section).getByText('Off')).toBeInTheDocument();
    expect(within(section).getByText('No Wazuh rule.')).toBeInTheDocument();
    first.unmount();

    renderPage('/mitre?technique=T1110');
    expect(
      await screen.findByText(
        '75 Wazuh rules raise alerts (level 10 or higher). 22 Wazuh rules record events only.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'SSH password guessing' }));
    expect(location()).toBe('/rules?rule=r1');
  });

  it("says so when Wazuh's rules are missing, instead of 'no rule'", async () => {
    const api = mockApi();
    api.coverage = WAZUH_DOWN;
    renderPage('/mitre?view=rules');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Wazuh's rules couldn't be read");
    expect(tile('No rule')).toHaveTextContent('—');
    expect(screen.queryByRole('button', { name: /: No rule$/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'OS Credential Dumping, T1003: Unknown' }),
    ).toBeInTheDocument();

    api.coverage = COVERAGE;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: /: No rule$/ }).length).toBeGreaterThan(200);
  });

  it('keeps the alert views working when the rules fail to load', async () => {
    const api = mockApi();
    api.rulesFailing = true;
    renderPage('/mitre?technique=T1110');
    expect(await screen.findByText('Rules broke')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Show these 12 alerts' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Rules' }));
    api.rulesFailing = false;
    const alert = screen.getByRole('alert');
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('button', { name: 'Brute Force, T1110: Raises alerts' }),
    ).toBeInTheDocument();
  });
});
