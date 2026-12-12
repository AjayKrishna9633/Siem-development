import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { AgentDetailPage } from './AgentDetailPage.tsx';
import { makeAgent, signInAs } from '../test-fixtures.ts';
import type { IAgent, IAgentDetail } from '../types/agent.types.ts';

const ok = (data: unknown) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const detail = (overrides: Partial<IAgent> = {}, installedWithLink = false): IAgentDetail => ({
  ...makeAgent(overrides),
  installedWithLink,
});

// Serves the agent (with an empty inventory) and records removals.
const serve = (agent: IAgentDetail, removal: 'ok' | 'down' = 'ok') => {
  const removed: string[] = [];
  server.use(
    http.get('*/api/agents/:id', () => ok(agent)),
    http.get('*/api/agents/:id/inventory/:section', () => ok(null)),
    http.delete('*/api/agents/:id', ({ params }) => {
      if (removal === 'down') {
        return HttpResponse.json(
          { code: 'AGENT_MANAGER_UNAVAILABLE', message: "SIEMple can't reach the Wazuh manager." },
          { status: 503 },
        );
      }
      removed.push(String(params.id));
      return ok({
        wazuhId: agent.wazuhId,
        name: agent.name,
        installedWithLink: false,
        notified: 1,
      });
    }),
  );
  return removed;
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/agents/007']}>
      <Toaster />
      <Routes>
        <Route path="/agents" element={<p>Agents list</p>} />
        <Route path="/agents/:id" element={<AgentDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );

const openDialog = async () => {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole('button', { name: 'Remove agent' }));
  return { user, dialog: await screen.findByRole('dialog') };
};

describe('removing an agent from its detail page', () => {
  beforeEach(() => signInAs('admin'));

  it.each(['t1_analyst', 't2_analyst'] as const)('hides the danger zone from %s', async (role) => {
    signInAs(role);
    serve(detail());
    renderPage();
    await screen.findByRole('heading', { name: 'web-01' });
    expect(screen.queryByText('Danger zone')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove agent' })).not.toBeInTheDocument();
  });

  it('keeps Remove off until the name is typed exactly', async () => {
    serve(detail());
    const { user, dialog } = await openDialog();
    const confirm = within(dialog).getByRole('button', { name: 'Remove agent' });
    const input = within(dialog).getByLabelText('Type web-01 to confirm');

    expect(confirm).toBeDisabled();
    await user.type(input, 'web-0');
    expect(confirm).toBeDisabled();
    await user.type(input, '1 ');
    expect(confirm).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'WEB-01');
    expect(confirm).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'web-01');
    expect(confirm).toBeEnabled();
  });

  it('warns harder when the agent is connected', async () => {
    serve(detail({ status: 'active' }));
    const { dialog } = await openDialog();
    expect(within(dialog).getByText(/connected and sending events now/)).toBeInTheDocument();
  });

  it("doesn't show that warning for a disconnected agent", async () => {
    serve(detail({ status: 'disconnected' }));
    const { dialog } = await openDialog();
    expect(within(dialog).queryByText(/connected and sending events now/)).not.toBeInTheDocument();
  });

  it('says a command-installed agent comes back unless it is uninstalled first', async () => {
    serve(detail({}, false));
    const { dialog } = await openDialog();
    expect(within(dialog).getByText(/registers again by itself/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/can't register again/)).not.toBeInTheDocument();
  });

  it("says a link-installed agent can't come back", async () => {
    serve(detail({}, true));
    const { dialog } = await openDialog();
    expect(within(dialog).getByText(/can't register again by itself/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/registers again by itself/)).not.toBeInTheDocument();
  });

  it.each([
    ['ubuntu', 'Debian / Ubuntu', 'sudo apt-get remove --purge wazuh-agent'],
    ['rocky', 'RHEL / Rocky / Fedora', 'sudo dnf remove wazuh-agent'],
    ['windows', 'Windows (PowerShell as Administrator)', 'msiexec.exe /x'],
  ])('shows the uninstall command for %s', async (platform, label, command) => {
    serve(detail({ os: { name: 'Some OS', platform, version: '1' } }));
    const { dialog } = await openDialog();
    expect(within(dialog).getByLabelText(label)).toHaveTextContent(command);
    expect(within(dialog).getAllByRole('button', { name: /^Copy / })).toHaveLength(1);
  });

  it('shows every uninstall command when the OS is unknown', async () => {
    serve(detail({ os: { name: null, platform: null, version: null } }));
    const { dialog } = await openDialog();
    expect(within(dialog).getAllByRole('button', { name: /^Copy / })).toHaveLength(3);
  });

  it('removes the agent, then goes back to the list with a toast', async () => {
    const removed = serve(detail());
    const { user, dialog } = await openDialog();
    await user.type(within(dialog).getByLabelText('Type web-01 to confirm'), 'web-01');
    await user.click(within(dialog).getByRole('button', { name: 'Remove agent' }));

    expect(await screen.findByText('Agents list')).toBeInTheDocument();
    expect(await screen.findByText(/Removed web-01\. Uninstall the agent software/)).toBeVisible();
    expect(removed).toEqual(['007']);
  });

  it('shows an error in the dialog and stays put when removal fails', async () => {
    serve(detail(), 'down');
    const { user, dialog } = await openDialog();
    await user.type(within(dialog).getByLabelText('Type web-01 to confirm'), 'web-01');
    await user.click(within(dialog).getByRole('button', { name: 'Remove agent' }));

    expect(await within(dialog).findByText(/can't reach the Wazuh manager/)).toBeInTheDocument();
    expect(screen.queryByText('Agents list')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Remove agent' })).toBeEnabled();
  });
});
