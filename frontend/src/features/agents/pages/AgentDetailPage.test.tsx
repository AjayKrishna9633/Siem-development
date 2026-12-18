import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { AgentDetailPage } from './AgentDetailPage.tsx';
import { makeAgent, signInAs } from '../test-fixtures.ts';
import { makeEvent } from '@/features/events/test-fixtures.ts';
import { makeCheck, makePolicy } from '@/features/sca/test-fixtures.ts';
import type { IAgent } from '../types/agent.types.ts';
import type {
  IAgentHardware,
  IAgentNetwork,
  IAgentOs,
  IAgentProcess,
  IHotfix,
  IInstalledPackage,
} from '../types/inventory.types.ts';

const SCANNED = '2026-11-30T07:03:10.000Z';

const LINUX_OS: IAgentOs = {
  family: 'linux',
  name: 'Ubuntu',
  version: '24.04.3 LTS (Noble Numbat)',
  major: '24',
  minor: '04',
  codename: 'noble',
  platform: 'ubuntu',
  build: null,
  displayVersion: null,
  kernelName: 'Linux',
  kernelRelease: '6.8.0-88-generic',
  kernelVersion: '#89-Ubuntu SMP',
  architecture: 'x86_64',
  hostname: 'lab-ubuntu-01',
  scannedAt: SCANNED,
};

const WINDOWS_OS: IAgentOs = {
  ...LINUX_OS,
  family: 'windows',
  name: 'Microsoft Windows 11 Home Single Language',
  version: '10.0.26200.9974',
  codename: null,
  platform: 'windows',
  build: '26200.9974',
  displayVersion: '25H2',
  kernelName: null,
  kernelRelease: null,
  kernelVersion: null,
  hostname: 'WIN-LAB-01',
};

const HARDWARE: IAgentHardware = {
  cpuName: 'Intel(R) Core(TM) i5-1235U',
  cpuCores: 12,
  cpuMhz: 2496,
  ramTotalBytes: 16 * 1024 ** 3,
  ramFreeBytes: 6 * 1024 ** 3,
  ramUsagePercent: 62,
  boardSerial: null,
  scannedAt: SCANNED,
};

const NETWORK: IAgentNetwork = {
  truncated: false,
  interfaces: [
    {
      name: 'eth0',
      adapter: null,
      type: 'ethernet',
      state: 'up',
      mac: '02:00:00:00:00:01',
      mtu: 1500,
      rx: { bytes: 72_034_489, packets: 1, errors: 0, dropped: 0 },
      tx: { bytes: 3_374_046, packets: 1, errors: 0, dropped: 0 },
      addresses: [
        { protocol: 'ipv4', address: '10.20.24.231', netmask: '255.255.248.0', broadcast: null },
      ],
      protocols: [{ protocol: 'ipv4', gateway: '10.20.24.1', dhcp: 'enabled' }],
      scannedAt: SCANNED,
    },
  ],
};

const pkg = (name: string): IInstalledPackage => ({
  name,
  version: '1.0',
  architecture: 'amd64',
  format: 'deb',
  vendor: null,
  description: null,
  source: null,
  section: null,
  priority: null,
  sizeBytes: null,
  location: null,
  installedAt: null,
  scannedAt: SCANNED,
});
const PACKAGES = Array.from({ length: 120 }, (_, i) => pkg(`pkg-${String(i).padStart(3, '0')}`));

const WINDOWS_PROCESS: IAgentProcess = {
  pid: 4,
  ppid: 0,
  name: 'System',
  command: null,
  args: null,
  user: null,
  group: null,
  state: null,
  priority: 8,
  nice: null,
  threads: 200,
  vmSizeBytes: null,
  residentBytes: 155_648,
  startedAt: null,
  scannedAt: SCANNED,
};

interface IServed {
  agent?: IAgent | 'not-found' | 'down';
  hardware?: IAgentHardware | null;
  os?: IAgentOs | null;
  processes?: IAgentProcess[];
  hotfixes?: IHotfix[];
}

const ok = (data: unknown) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

// Serves the agent and its inventory like the API: lists page and filter by name.
const serve = (served: IServed = {}) => {
  const requests: URL[] = [];
  server.use(
    http.get('*/api/agents/:id', () => {
      const agent = served.agent ?? makeAgent();
      if (agent === 'not-found') {
        return HttpResponse.json({ code: 'AGENT_NOT_FOUND', message: 'No agent' }, { status: 404 });
      }
      if (agent === 'down') {
        return HttpResponse.json(
          { code: 'AGENT_MANAGER_UNAVAILABLE', message: "SIEMple can't reach the Wazuh manager." },
          { status: 503 },
        );
      }
      return ok(agent);
    }),
    http.get('*/api/agents/:id/inventory/:section', ({ request, params }) => {
      const url = new URL(request.url);
      requests.push(url);
      const list = <T,>(rows: T[], name: (row: T) => string) => {
        const search = url.searchParams.get('search') ?? '';
        const limit = Number(url.searchParams.get('limit'));
        const offset = Number(url.searchParams.get('offset'));
        const matching = rows.filter((row) => name(row).includes(search));
        return ok({
          items: matching.slice(offset, offset + limit),
          total: matching.length,
          limit,
          offset,
        });
      };
      switch (params.section) {
        case 'hardware':
          return ok(served.hardware === undefined ? HARDWARE : served.hardware);
        case 'os':
          return ok(served.os === undefined ? LINUX_OS : served.os);
        case 'network':
          return ok(NETWORK);
        case 'packages':
          return list(PACKAGES, (p) => p.name);
        case 'processes':
          return list(served.processes ?? [], (p) => p.name ?? '');
        case 'hotfixes':
          return list(served.hotfixes ?? [], (h) => h.id);
        default:
          return list([], () => '');
      }
    }),
  );
  return { sections: () => requests.map((u) => u.pathname.split('/').pop()), requests };
};

const renderPage = (url = '/agents/007') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/agents" element={<p>Agents list</p>} />
        <Route path="/agents/:id" element={<AgentDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('AgentDetailPage', () => {
  beforeEach(() => signInAs('t1_analyst'));

  it('shows the agent and its overview to an analyst', async () => {
    serve();
    renderPage();

    expect(await screen.findByRole('heading', { name: 'web-01' })).toBeInTheDocument();
    expect(screen.getByText('192.168.1.50')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();

    expect(await screen.findByText('Intel(R) Core(TM) i5-1235U')).toBeInTheDocument();
    expect(screen.getByText('12 at 2496 MHz')).toBeInTheDocument();
    expect(screen.getByText('16.0 GB')).toBeInTheDocument();
    expect(screen.getByText(/62% \(6\.0 GB free\)/)).toBeInTheDocument();
    expect(screen.getByText('Linux 6.8.0-88-generic')).toBeInTheDocument();
    expect(screen.queryByText('Build')).not.toBeInTheDocument();
    expect(screen.getByText(/Wazuh refreshes this about once an hour/)).toBeInTheDocument();
    // No Windows updates tab on Linux.
    expect(screen.queryByRole('tab', { name: 'Windows updates' })).not.toBeInTheDocument();
  });

  it('shows the Windows release and build, and a Windows updates tab', async () => {
    const user = userEvent.setup();
    serve({
      agent: makeAgent({
        os: { name: 'Microsoft Windows 11', platform: 'windows', version: '10.0.26200' },
      }),
      os: WINDOWS_OS,
      hotfixes: [{ id: 'KB5066128', scannedAt: SCANNED }],
    });
    renderPage();

    expect(await screen.findByText('25H2')).toBeInTheDocument();
    expect(screen.getByText('26200.9974')).toBeInTheDocument();
    expect(screen.queryByText('Kernel')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Windows updates' }));
    expect(await screen.findByText('KB5066128')).toBeInTheDocument();
  });

  it('loads each tab only when it is opened', async () => {
    const user = userEvent.setup();
    const api = serve();
    renderPage();
    await screen.findByText('Intel(R) Core(TM) i5-1235U');
    expect(api.sections().sort()).toEqual(['hardware', 'os']);

    await user.click(screen.getByRole('tab', { name: 'Network' }));
    expect(await screen.findByText('eth0')).toBeInTheDocument();
    expect(screen.getByText('10.20.24.1')).toBeInTheDocument();
    expect(screen.getByText('68.7 MB')).toBeInTheDocument();
    expect(api.sections()).not.toContain('packages');
  });

  it('pages through software on the server', async () => {
    const user = userEvent.setup();
    const api = serve();
    renderPage('/agents/007?tab=software');

    expect(await screen.findByText('pkg-000')).toBeInTheDocument();
    expect(screen.getByText('1-50 of 120')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('pkg-050')).toBeInTheDocument();
    expect(screen.getByText('51-100 of 120')).toBeInTheDocument();
    const last = api.requests.at(-1);
    expect(last?.searchParams.get('offset')).toBe('50');
    expect(last?.searchParams.get('limit')).toBe('50');
  });

  it('searches on the server, and never sends a search the API would refuse', async () => {
    const user = userEvent.setup();
    const api = serve();
    renderPage('/agents/007?tab=software');
    await screen.findByText('pkg-000');

    await user.type(screen.getByPlaceholderText('Search software...'), 'pkg-11');
    expect(await screen.findByText('1-10 of 10')).toBeInTheDocument();
    expect(api.requests.at(-1)?.searchParams.get('search')).toBe('pkg-11');

    const box = screen.getByPlaceholderText('Search software...');
    await user.clear(box);
    await user.type(box, '-lib');
    expect(await screen.findByRole('alert')).toHaveTextContent("Search can't start with a hyphen.");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(api.requests.some((u) => u.searchParams.get('search')?.startsWith('-'))).toBe(false);
  });

  it('shows a dash where Windows reports no process user or state', async () => {
    serve({ os: WINDOWS_OS, processes: [WINDOWS_PROCESS] });
    renderPage('/agents/007?tab=processes');

    const row = (await screen.findByText('System')).closest('tr');
    expect(row).not.toBeNull();
    const cells = within(row as HTMLElement)
      .getAllByRole('cell')
      .map((c) => c.textContent);
    expect(cells).toEqual(['4', 'System', '—', '—', '152 KB', '—', '—']);
  });

  it('says there is no inventory yet for an agent that never connected, without asking for it', async () => {
    const api = serve({ agent: makeAgent({ status: 'never_connected', lastKeepAliveAt: null }) });
    renderPage();

    expect(await screen.findByText('No inventory yet')).toBeInTheDocument();
    expect(screen.getByText('Never')).toBeInTheDocument();
    expect(api.requests).toEqual([]);
  });

  it('warns that a disconnected agent shows its last inventory', async () => {
    serve({ agent: makeAgent({ status: 'disconnected' }) });
    renderPage();

    expect(await screen.findByRole('status')).toHaveTextContent(
      'This agent is disconnected. The inventory below is the last one it reported.',
    );
  });

  it('says so when Wazuh has no such agent', async () => {
    const user = userEvent.setup();
    serve({ agent: 'not-found' });
    renderPage('/agents/042');

    expect(await screen.findByText('Agent not found')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Back to agents/ }));
    expect(screen.getByText('Agents list')).toBeInTheDocument();
  });

  it('shows the error when the Wazuh manager is down', async () => {
    serve({ agent: 'down' });
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "SIEMple can't reach the Wazuh manager.",
    );
  });

  it('opens the tab named in the URL, and moves between tabs with the arrow keys', async () => {
    const user = userEvent.setup();
    serve();
    renderPage('/agents/007?tab=ports');

    const ports = await screen.findByRole('tab', { name: 'Ports' });
    expect(ports).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('No open ports reported')).toBeInTheDocument();

    ports.focus();
    await user.keyboard('{ArrowRight}');
    const processes = screen.getByRole('tab', { name: 'Processes' });
    expect(processes).toHaveAttribute('aria-selected', 'true');
    expect(processes).toHaveFocus();
    await waitFor(() => expect(screen.getByText('No processes reported')).toBeInTheDocument());
  });

  it("shows the agent's own events, with a link to the full Events page", async () => {
    const user = userEvent.setup();
    serve();
    const eventRequests: URLSearchParams[] = [];
    server.use(
      http.get('*/api/events', ({ request }) => {
        eventRequests.push(new URL(request.url).searchParams);
        return ok({
          items: [makeEvent({ agent: { id: '007', name: 'web-01', ip: null } })],
          nextCursor: null,
        });
      }),
    );
    renderPage('/agents/007?tab=events');

    expect(await screen.findByText(/brute force trying/)).toBeInTheDocument();
    expect(eventRequests.at(-1)?.get('agentId')).toBe('007');
    // Every row is this agent, so there's no agent column.
    expect(screen.queryByRole('columnheader', { name: 'Agent' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Events' })).toHaveAttribute(
      'href',
      '/events?agent=007',
    );

    await user.selectOptions(screen.getByLabelText(/Severity/), 'critical');
    await waitFor(() => expect(eventRequests.at(-1)?.get('minLevel')).toBe('15'));
  });

  it('has a Configuration assessment tab right after Files, and loads it only when opened', async () => {
    const user = userEvent.setup();
    serve();
    let scaRequests = 0;
    server.use(
      http.get('*/api/agents/007/sca', () => {
        scaRequests++;
        return ok([makePolicy()]);
      }),
      http.get('*/api/agents/007/sca/:policyId/checks', () =>
        ok({
          items: [makeCheck(100, { title: 'Ensure SSH is hardened.' })],
          total: 1,
          limit: 50,
          offset: 0,
        }),
      ),
    );
    renderPage();
    await screen.findByText('Intel(R) Core(TM) i5-1235U');
    const names = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(names.indexOf('Configuration assessment')).toBe(names.indexOf('Files') + 1);
    expect(scaRequests).toBe(0);

    await user.click(screen.getByRole('tab', { name: 'Configuration assessment' }));
    expect(await screen.findByText('Ensure SSH is hardened.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Configuration assessment' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(scaRequests).toBe(1);
  });

  it('opens the assessment tab named in the URL, and tells a disconnected agent its results are the last ones', async () => {
    serve({ agent: makeAgent({ status: 'disconnected' }) });
    server.use(
      http.get('*/api/agents/007/sca', () => ok([makePolicy()])),
      http.get('*/api/agents/007/sca/:policyId/checks', () =>
        ok({ items: [], total: 0, limit: 50, offset: 0 }),
      ),
    );
    renderPage('/agents/007?tab=sca');

    expect(await screen.findByRole('tab', { name: 'Configuration assessment' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('heading', { name: makePolicy().name })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('status')
        .map((n) => n.textContent)
        .join(' '),
    ).toMatch(/results of its last scan/);
  });

  it('shows no assessment for an agent that never connected', async () => {
    serve({ agent: makeAgent({ status: 'never_connected', lastKeepAliveAt: null }) });
    renderPage('/agents/007?tab=sca');
    expect(await screen.findByText('No inventory yet')).toBeInTheDocument();
  });

  it('falls back to the overview for a tab it does not know', async () => {
    serve();
    renderPage('/agents/007?tab=users');

    expect(await screen.findByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
