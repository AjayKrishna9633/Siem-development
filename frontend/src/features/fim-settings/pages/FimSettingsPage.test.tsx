import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { http, HttpResponse } from 'msw';
import { Toaster } from 'sonner';
import { server } from '@/test/server.ts';
import { useAuthStore } from '@/features/auth';
import type { Permission } from '@/features/auth';
import { SettingsHome } from '@/components/common/SettingsTabs.tsx';
import { FimSettingsPage } from './FimSettingsPage.tsx';
import type { FimExtras, IFimSettings } from '../types/fimSettings.types.ts';

vi.mock('@/features/auth/api/authApi.ts', () => ({ authService: { logout: vi.fn() } }));

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });

const empty = (): FimExtras => ({
  linux: { watch: [], ignore: [] },
  windows: { watch: [], ignore: [] },
});

const settingsWith = (extras: FimExtras, version = 0): IFimSettings => ({
  defaults: {
    linux: {
      watched: [
        { path: '/etc', diffs: false },
        { path: '/etc/sudoers', diffs: true },
      ],
      registry: [],
      ignored: ['/etc/passwd.lock'],
      noDiff: ['/etc/shadow'],
    },
    windows: {
      watched: [{ path: '%WINDIR%\\System32\\Tasks', diffs: false }],
      registry: ['HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'],
      ignored: ['%WINDIR%\\System32\\Tasks\\Microsoft\\Windows\\UpdateOrchestrator\\Schedule Scan'],
      noDiff: [],
    },
  },
  extras,
  version,
  updatedAt: version > 0 ? '2026-12-11T10:00:00.000Z' : null,
  limits: { perList: 50, pathLength: 255 },
});

const signInAs = (permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@example.com', username: 'admin', role: 'admin', permissions },
    isAuthenticated: true,
    isLoading: false,
  });

const renderPage = () =>
  render(
    <MemoryRouter>
      <FimSettingsPage />
      <Toaster />
    </MemoryRouter>,
  );

afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

describe('FimSettingsPage', () => {
  it("shows SIEMple's defaults read-only, per system", async () => {
    const user = userEvent.setup();
    server.use(http.get('*/api/settings/file-integrity', () => ok(settingsWith(empty()))));
    renderPage();

    expect(await screen.findByText('/etc/sudoers')).toBeInTheDocument();
    expect(screen.getByText('changed lines')).toBeInTheDocument();
    expect(screen.getByText('/etc/shadow')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove \/etc/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'windows' }));
    expect(screen.getByText(/UpdateOrchestrator\\Schedule Scan$/)).toBeInTheDocument();
    expect(screen.getByText(/CurrentVersion\\Run$/)).toBeInTheDocument();
  });

  it('adds paths for both systems and saves them with the version it read', async () => {
    const user = userEvent.setup();
    const saved: unknown[] = [];
    server.use(
      http.get('*/api/settings/file-integrity', () => ok(settingsWith(empty(), 3))),
      http.put('*/api/settings/file-integrity', async ({ request }) => {
        const body = (await request.json()) as { expectedVersion: number } & FimExtras;
        saved.push(body);
        const { expectedVersion, ...extras } = body;
        return ok({ settings: settingsWith(extras, expectedVersion + 1), baseline: 'applied' });
      }),
    );
    renderPage();
    await screen.findByText('/etc/sudoers');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await user.type(screen.getByLabelText(/add to your watched paths \(linux\)/i), '/opt/app');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0] as HTMLElement);
    await user.type(
      screen.getByLabelText(/add to your ignored paths \(linux\)/i),
      '/opt/app/cache',
    );
    await user.click(screen.getAllByRole('button', { name: 'Add' })[1] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'windows' }));
    await user.type(screen.getByLabelText(/add to your watched paths \(windows\)/i), 'C:\\Tools');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0] as HTMLElement);

    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/Agents reload their configuration/)).toBeInTheDocument();
    expect(saved).toEqual([
      {
        expectedVersion: 3,
        linux: { watch: ['/opt/app'], ignore: ['/opt/app/cache'] },
        windows: { watch: ['C:\\Tools'], ignore: [] },
      },
    ]);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('refuses a duplicate before sending, ignoring case on Windows', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/settings/file-integrity', () =>
        ok(settingsWith({ ...empty(), windows: { watch: ['C:\\Tools'], ignore: [] } }, 1)),
      ),
    );
    renderPage();
    await screen.findByText('/etc/sudoers');
    await user.click(screen.getByRole('button', { name: 'windows' }));
    await user.type(screen.getByLabelText(/add to your watched paths \(windows\)/i), 'c:\\tools');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0] as HTMLElement);
    expect(screen.getByText('This path is already in the list')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it("shows the server's reason next to each refused path, on that path's system", async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/settings/file-integrity', () => ok(settingsWith(empty()))),
      http.put('*/api/settings/file-integrity', () =>
        HttpResponse.json(
          {
            statusCode: 400,
            message: 'Validation Error',
            data: [
              {
                field: 'windows.ignore.0',
                message:
                  'This would hide %WINDIR%\\System32\\Tasks, which SIEMple watches because attackers use it to stay on a host',
              },
            ],
          },
          { status: 400 },
        ),
      ),
    );
    renderPage();
    await screen.findByText('/etc/sudoers');
    await user.click(screen.getByRole('button', { name: 'windows' }));
    await user.type(
      screen.getByLabelText(/add to your ignored paths \(windows\)/i),
      'C:\\Windows\\System32\\Tasks\\Evil',
    );
    await user.click(screen.getAllByRole('button', { name: 'Add' })[1] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'linux' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const ignored = await screen.findByRole('list', { name: 'Your ignored paths (Windows)' });
    expect(within(ignored).getByRole('alert')).toHaveTextContent(/would hide .*Tasks/);

    // Removing the entry clears its error and leaves the draft clean.
    await user.click(screen.getByRole('button', { name: /Remove C:\\Windows/ }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks to reload when someone else saved first, and reloads their paths', async () => {
    const user = userEvent.setup();
    let current = settingsWith(empty(), 0);
    server.use(
      http.get('*/api/settings/file-integrity', () => ok(current)),
      http.put('*/api/settings/file-integrity', () =>
        HttpResponse.json(
          {
            statusCode: 409,
            message: 'changed',
            code: 'FIM_SETTINGS_CHANGED_ELSEWHERE',
            data: null,
          },
          { status: 409 },
        ),
      ),
    );
    renderPage();
    await screen.findByText('/etc/sudoers');
    await user.type(screen.getByLabelText(/add to your watched paths \(linux\)/i), '/opt/mine');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0] as HTMLElement);

    current = settingsWith({ ...empty(), linux: { watch: ['/opt/theirs'], ignore: [] } }, 1);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Someone else changed these paths/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(await screen.findByText('/opt/theirs')).toBeInTheDocument();
    expect(screen.queryByText('/opt/mine')).not.toBeInTheDocument();
    expect(screen.queryByText(/Someone else changed/)).not.toBeInTheDocument();
  });

  it('says when agents get the change later because Wazuh is down', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/settings/file-integrity', () => ok(settingsWith(empty()))),
      http.put('*/api/settings/file-integrity', () =>
        ok({
          settings: settingsWith({ ...empty(), linux: { watch: ['/opt/a'], ignore: [] } }, 1),
          baseline: 'pending',
        }),
      ),
    );
    renderPage();
    await screen.findByText('/etc/sudoers');
    await user.type(screen.getByLabelText(/add to your watched paths \(linux\)/i), '/opt/a');
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Wazuh can't be reached right now/)).toBeInTheDocument();
  });
});

describe('Settings navigation', () => {
  it('shows Email and File integrity tabs to an admin who can use both', async () => {
    signInAs(['settings.manage', 'agents.manage']);
    server.use(http.get('*/api/settings/file-integrity', () => ok(settingsWith(empty()))));
    renderPage();
    expect(await screen.findByRole('link', { name: 'Email' })).toHaveAttribute(
      'href',
      '/settings/email',
    );
    expect(screen.getByRole('link', { name: 'File integrity' })).toHaveAttribute(
      'href',
      '/settings/file-integrity',
    );
  });

  it('opens the first Settings page the user may use', async () => {
    signInAs(['agents.manage']);
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/settings" element={<SettingsHome />} />
          <Route path="/settings/file-integrity" element={<p>fim page</p>} />
          <Route path="/settings/email" element={<p>email page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText('fim page')).toBeInTheDocument());
  });
});
