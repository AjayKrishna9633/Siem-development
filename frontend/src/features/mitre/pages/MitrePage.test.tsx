import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { MitrePage } from '@/features/mitre';
import type { ITechniqueCounts } from '../types/mitre.types.ts';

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

const mockApi = (counts: ITechniqueCounts = COUNTS) => {
  const state = { counts, failing: false, requests: [] as URLSearchParams[] };
  server.use(
    http.get('*/api/alerts/mitre', ({ request }) => {
      state.requests.push(new URL(request.url).searchParams);
      return state.failing
        ? HttpResponse.json({ statusCode: 500, message: 'Something broke' }, { status: 500 })
        : ok(state.counts);
    }),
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
    expect(await within(drawer).findByText('No alerts match these filters.')).toBeInTheDocument();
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
