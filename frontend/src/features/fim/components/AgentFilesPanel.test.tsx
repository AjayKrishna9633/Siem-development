import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { signInAs } from '@/features/agents/test-fixtures.ts';
import { AgentFilesPanel } from './AgentFilesPanel.tsx';
import { SCAN_POLL_MS } from '../hooks/useFim.ts';
import { makeFile } from '../test-fixtures.ts';
import type { IFimCapabilities, IFimFile, IFimScan } from '../types/fim.types.ts';

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const FINISHED: IFimScan = {
  startedAt: '2026-12-08T10:00:26+00:00',
  endedAt: '2026-12-08T10:00:27+00:00',
};

// A fake agent 001: its files, its last scan, and what Scan now does.
const ALL_OK: IFimCapabilities = { whodata: 'active', diff: 'ok', diffFailure: null };

const serve = (
  opts: {
    files?: IFimFile[];
    scan?: IFimScan | null;
    startStatus?: number;
    capabilities?: IFimCapabilities | 'error';
  } = {},
) => {
  const state = {
    scan: opts.scan === undefined ? FINISHED : opts.scan,
    fileRequests: [] as URLSearchParams[],
    started: 0,
  };
  server.use(
    http.get('*/api/agents/001/fim/last-scan', () => ok(state.scan)),
    http.get('*/api/agents/001/fim/capabilities', () =>
      opts.capabilities === 'error'
        ? HttpResponse.json({ message: 'Wazuh is down' }, { status: 503 })
        : ok(opts.capabilities ?? ALL_OK),
    ),
    http.get('*/api/agents/001/fim', ({ request }) => {
      const params = new URL(request.url).searchParams;
      state.fileRequests.push(params);
      const all = opts.files ?? [makeFile('/etc/hosts'), makeFile('/etc/ssh/sshd_config')];
      const search = params.get('search');
      const items = search ? all.filter((f) => f.path.includes(search)) : all;
      return ok({ items, total: items.length, limit: 50, offset: 0 });
    }),
    http.post('*/api/agents/001/fim/scan', () => {
      if (opts.startStatus === 409) {
        return HttpResponse.json(
          {
            message: "The agent isn't connected, so it can't scan now. It scans when it reconnects",
          },
          { status: 409 },
        );
      }
      state.started++;
      return HttpResponse.json(
        { statusCode: 202, message: 'File scan started', data: null },
        { status: 202 },
      );
    }),
  );
  return state;
};

const renderPanel = () =>
  render(
    <MemoryRouter>
      <AgentFilesPanel agentId="001" />
    </MemoryRouter>,
  );

describe('AgentFilesPanel', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the last scan and the monitored files to an analyst, without Scan now', async () => {
    signInAs('t1_analyst');
    serve();
    renderPanel();
    expect(await screen.findByText('/etc/ssh/sshd_config')).toBeInTheDocument();
    expect(screen.getByText(/took 1 s/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Scan now' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Show changes' })[0]).toHaveAttribute(
      'href',
      '/fim?agent=001&path=%2Fetc%2Fhosts&range=30d',
    );
  });

  it('searches paths on the server, and never sends a search the API would refuse', async () => {
    signInAs('t1_analyst');
    const api = serve();
    renderPanel();
    await screen.findByText('/etc/hosts');
    await userEvent.type(screen.getByPlaceholderText('Search paths...'), 'ssh');
    await waitFor(() => expect(api.fileRequests.at(-1)?.get('search')).toBe('ssh'));
    expect(await screen.findByText('/etc/ssh/sshd_config')).toBeInTheDocument();

    await userEvent.clear(screen.getByPlaceholderText('Search paths...'));
    await userEvent.type(screen.getByPlaceholderText('Search paths...'), '-etc');
    expect(await screen.findByRole('alert')).toHaveTextContent(/hyphen/);
    expect(api.fileRequests.every((p) => p.get('search') !== '-etc')).toBe(true);
  });

  it('says when there has been no scan and no files yet', async () => {
    signInAs('t1_analyst');
    serve({ files: [], scan: null });
    renderPanel();
    expect(await screen.findByText(/after the agent's first scan/)).toBeInTheDocument();
    expect(screen.getByText('None yet')).toBeInTheDocument();
  });

  it('lets an admin scan now: shows Scanning… until the scan ends, then reloads the files', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    signInAs('admin');
    const api = serve();
    renderPanel();
    await screen.findByText('/etc/hosts');
    const before = api.fileRequests.length;

    await user.click(screen.getByRole('button', { name: 'Scan now' }));
    expect(await screen.findAllByText('Scanning…')).not.toHaveLength(0);
    expect(api.started).toBe(1);

    // Still running at the first poll ...
    api.scan = { startedAt: '2026-12-08T12:35:58+00:00', endedAt: null };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
    });
    expect(screen.getByRole('button', { name: 'Scanning…' })).toBeDisabled();
    // ... finished at the next.
    api.scan = { startedAt: '2026-12-08T12:35:58+00:00', endedAt: '2026-12-08T12:35:59+00:00' };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCAN_POLL_MS);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Scan now' })).toBeEnabled());
    await waitFor(() => expect(api.fileRequests.length).toBeGreaterThan(before));
  });

  it("explains when the agent isn't connected", async () => {
    signInAs('admin');
    serve({ startStatus: 409 });
    renderPanel();
    await screen.findByText('/etc/hosts');
    await userEvent.click(screen.getByRole('button', { name: 'Scan now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/isn't connected/);
    expect(screen.getByRole('button', { name: 'Scan now' })).toBeEnabled();
  });

  describe('notices about what the agent records', () => {
    const WHO = /Who made each change isn't recorded/;
    const LINES = /Config file changes arrive without the changed lines/;

    it('shows nothing while whodata and diffs work, or when the check fails', async () => {
      signInAs('admin');
      serve();
      const { unmount } = renderPanel();
      expect(await screen.findByText('/etc/hosts')).toBeInTheDocument();
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
      unmount();

      serve({ capabilities: 'error' });
      renderPanel();
      expect(await screen.findByText('/etc/hosts')).toBeInTheDocument();
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
      // The failed check doesn't put an error on the tab either.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('explains both problems to an admin, with the fix', async () => {
      signInAs('admin');
      serve({
        capabilities: {
          whodata: 'fallback',
          diff: 'failing',
          diffFailure: { eventTime: '2026-12-11T15:09:25Z', path: '/etc/crontab' },
        },
      });
      renderPanel();
      const who = await screen.findByRole('note', { name: WHO });
      expect(who).toHaveTextContent(/auditd isn't running/);
      expect(who).toHaveTextContent('systemctl enable --now auditd');
      const lines = screen.getByRole('note', { name: LINES });
      expect(lines).toHaveTextContent('/etc/crontab');
      expect(lines).toHaveTextContent('apt install diffutils');
    });

    it('tells an analyst what is missing, without the fix', async () => {
      signInAs('t1_analyst');
      serve({ capabilities: { whodata: 'fallback', diff: 'not-installed', diffFailure: null } });
      renderPanel();
      const who = await screen.findByRole('note', { name: WHO });
      expect(who).not.toHaveTextContent('auditd (');
      expect(who).not.toHaveTextContent('systemctl');
      const missing = screen.getByRole('note', { name: /will likely arrive without/ });
      expect(missing).toHaveTextContent(/no diffutils/);
      expect(missing).not.toHaveTextContent('apt install');
    });
  });
});
