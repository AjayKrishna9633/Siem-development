import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { server } from '@/test/server.ts';
import { EventsPage } from './EventsPage.tsx';
import { makeDetail, makeEvent } from '../test-fixtures.ts';
import type { IEvent } from '../types/event.types.ts';

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const Location: React.FC = () => <output data-testid="url">{useLocation().search}</output>;
const urlText = () => screen.getByTestId('url').textContent ?? '';

const renderPage = (url = '/events') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/events" element={<EventsPage />} />
      </Routes>
      <Location />
      <Toaster theme="dark" />
    </MemoryRouter>,
  );

const mockApi = (
  pages: (params: URLSearchParams) => { items: IEvent[]; nextCursor: string | null },
  details: IEvent[] = [],
) => {
  const requests: URLSearchParams[] = [];
  server.use(
    http.get('*/api/events/:id', ({ params }) => {
      const event = details.find((e) => e.id === params.id);
      return event
        ? ok(makeDetail(event))
        : HttpResponse.json({ message: 'This event does not exist' }, { status: 404 });
    }),
    http.get('*/api/events', ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      return ok(pages(params));
    }),
    http.get('*/api/agents', () =>
      ok([
        {
          wazuhId: '002',
          name: 'db-01',
          ip: null,
          status: 'active',
          os: { name: null, platform: null, version: null },
          version: null,
          groups: [],
          registeredAt: null,
          lastKeepAliveAt: null,
        },
      ]),
    ),
  );
  return requests;
};

const last = (requests: URLSearchParams[]) => requests.at(-1) as URLSearchParams;

describe('EventsPage', () => {
  it('loads the newest 50 events of the last 24 hours', async () => {
    const requests = mockApi(() => ({ items: [makeEvent()], nextCursor: null }));
    renderPage();

    expect(await screen.findByText(/brute force trying/)).toBeInTheDocument();
    const params = last(requests);
    expect(params.get('limit')).toBe('50');
    // No end is sent: this computer's clock may be behind.
    expect(params.has('to')).toBe(false);
    const ago = Date.now() - Date.parse(params.get('from') ?? '');
    expect(ago).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(ago).toBeLessThan(24 * 3_600_000 + 60_000);
    expect(screen.getByText('medium')).toBeInTheDocument();
    expect(screen.getByText('T1110')).toBeInTheDocument();
    expect(screen.getByText('Page 1 · 1 event')).toBeInTheDocument();
  });

  it('shows Wazuh levels as severities', async () => {
    mockApi(() => ({
      items: [
        makeEvent({ rule: { ...makeEvent().rule, level: 3 } }),
        makeEvent({ rule: { ...makeEvent().rule, level: 12 } }),
        makeEvent({ rule: { ...makeEvent().rule, level: 15 } }),
      ],
      nextCursor: null,
    }));
    renderPage();
    const table = await screen.findByRole('table', { name: 'Events' });
    await waitFor(() => expect(within(table).getByText('critical')).toBeInTheDocument());
    expect(within(table).getByText('high')).toBeInTheDocument();
    expect(within(table).getByText('low')).toBeInTheDocument();
  });

  it('filters by severity and keeps it in the URL', async () => {
    const requests = mockApi(() => ({ items: [], nextCursor: null }));
    renderPage();
    await screen.findByText(/No events in this period/);

    await userEvent.selectOptions(screen.getByLabelText(/Severity/), 'high');
    await waitFor(() => expect(last(requests).get('minLevel')).toBe('12'));
    expect(urlText()).toContain('severity=high');
    expect(screen.getByText('No events match these filters.')).toBeInTheDocument();
  });

  it('filters by an agent from a row, and lists agents from Wazuh too', async () => {
    const requests = mockApi(() => ({ items: [makeEvent()], nextCursor: null }));
    renderPage();
    const agentButton = await screen.findByRole('button', { name: 'web-01' });
    expect(screen.getByRole('option', { name: 'db-01 (002)' })).toBeInTheDocument();

    await userEvent.click(agentButton);
    await waitFor(() => expect(last(requests).get('agentId')).toBe('001'));
    expect(urlText()).toContain('agent=001');
  });

  it('waits for three characters before searching', async () => {
    const requests = mockApi(() => ({ items: [], nextCursor: null }));
    renderPage();
    await screen.findByText(/No events in this period/);
    const box = screen.getByRole('textbox', { name: 'Search events' });

    await userEvent.type(box, 'ab');
    expect(await screen.findByText(/at least 3 characters/)).toBeInTheDocument();
    expect(requests.every((p) => !p.has('q'))).toBe(true);

    await userEvent.type(box, 'c');
    await waitFor(() => expect(last(requests).get('q')).toBe('abc'));
    expect(screen.queryByText(/at least 3 characters/)).not.toBeInTheDocument();
  });

  it('opens an event with its log line, MITRE link and raw alert', async () => {
    const event = makeEvent();
    mockApi(() => ({ items: [event], nextCursor: null }), [event]);
    renderPage();

    await userEvent.click(
      await screen.findByRole('row', { name: /brute force trying.*Open details/ }),
    );
    const drawer = await screen.findByRole('dialog');
    expect(
      await within(drawer).findByText(/Invalid user nobody8 from 203.0.113.9/),
    ).toBeInTheDocument();
    expect(within(drawer).getByText(/Invalid user nobody7/)).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: /T1110/ })).toHaveAttribute(
      'href',
      'https://attack.mitre.org/techniques/T1110/',
    );
    expect(within(drawer).getByRole('link', { name: 'web-01' })).toHaveAttribute(
      'href',
      '/agents/001',
    );
    expect(urlText()).toContain(`event=${event.id}`);

    await userEvent.click(within(drawer).getByRole('button', { name: 'Show raw alert' }));
    expect(within(drawer).getByLabelText('Raw alert').textContent).toContain('"full_log"');
  });

  it('filters by a rule group picked on an event', async () => {
    const event = makeEvent();
    const requests = mockApi(() => ({ items: [event], nextCursor: null }), [event]);
    renderPage(`/events?event=${event.id}`);
    const drawer = await screen.findByRole('dialog');
    await userEvent.click(await within(drawer).findByRole('button', { name: 'sshd' }));
    await waitFor(() => expect(last(requests).get('group')).toBe('sshd'));
    expect(screen.getByLabelText(/Type/)).toHaveValue('sshd');
  });

  it('pages back in time with the cursor', async () => {
    const requests = mockApi((params) =>
      params.get('cursor')
        ? {
            items: [makeEvent({ rule: { ...makeEvent().rule, description: 'Older one' } })],
            nextCursor: null,
          }
        : { items: [makeEvent()], nextCursor: 'CURSOR-1' },
    );
    renderPage();
    await screen.findByText(/brute force trying/);
    await userEvent.click(screen.getByRole('button', { name: /Older/ }));
    expect(await screen.findByText('Older one')).toBeInTheDocument();
    expect(last(requests).get('cursor')).toBe('CURSOR-1');
    expect(screen.getByText('Page 2 · 1 event')).toBeInTheDocument();
  });

  it('shows the error and lets you try again', async () => {
    server.use(
      http.get('*/api/events', () =>
        HttpResponse.json(
          { message: 'Too many event requests. Wait a minute and try again' },
          { status: 429 },
        ),
      ),
      http.get('*/api/agents', () => ok([])),
    );
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Too many event requests/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
