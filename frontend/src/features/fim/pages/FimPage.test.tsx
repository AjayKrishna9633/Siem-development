import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { FimPage } from './FimPage.tsx';
import { makeChange, makeChangeDetail } from '../test-fixtures.ts';
import type { IFimChange } from '../types/fim.types.ts';

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });
const Location: React.FC = () => <output data-testid="url">{useLocation().search}</output>;
const urlText = () => screen.getByTestId('url').textContent ?? '';

const renderPage = (url = '/fim') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/fim" element={<FimPage />} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );

const mockApi = (items: IFimChange[]) => {
  const requests: URLSearchParams[] = [];
  server.use(
    http.get('*/api/fim/changes/:id', ({ params }) => {
      const change = items.find((c) => c.id === params.id);
      return change
        ? ok(makeChangeDetail(change))
        : HttpResponse.json({ message: 'gone' }, { status: 404 });
    }),
    http.get('*/api/fim/changes', ({ request }) => {
      requests.push(new URL(request.url).searchParams);
      return ok({ items, nextCursor: null });
    }),
    http.get('*/api/agents', () => ok([])),
  );
  return requests;
};
const last = (r: URLSearchParams[]) => r.at(-1) as URLSearchParams;

describe('FimPage', () => {
  it('lists the last 24 hours of file changes, saying what changed', async () => {
    const requests = mockApi([
      makeChange(),
      makeChange({
        path: '/etc/app.conf',
        changedAttributes: ['permission'],
        before: { permissions: 'rw-r--r--' },
        diff: { kind: 'metadata-only' },
      }),
      makeChange({ path: '/etc/new.conf', change: 'added', before: {}, diff: null }),
    ]);
    renderPage();
    const table = await screen.findByRole('table', { name: 'File changes' });
    expect(await within(table).findByText('sshd_config')).toBeInTheDocument();
    expect(within(table).getByText('Content')).toBeInTheDocument();
    expect(within(table).getByText('Permissions')).toBeInTheDocument();
    expect(within(table).getAllByText('Added')).toHaveLength(2); // the badge and "what changed"
    // No end is sent: this computer's clock may be behind.
    expect(last(requests).has('to')).toBe(false);
    const ago = Date.now() - Date.parse(last(requests).get('from') ?? '');
    expect(ago).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(ago).toBeLessThan(24 * 3_600_000 + 60_000);
  });

  it('filters by folder, or by one file, and keeps it in the URL', async () => {
    const requests = mockApi([]);
    renderPage();
    await screen.findByText(/No file changes in this period/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Folder' }), '/etc/ssh');
    await waitFor(() => expect(last(requests).get('folder')).toBe('/etc/ssh'));
    expect(urlText()).toContain('folder=%2Fetc%2Fssh');

    await userEvent.click(screen.getByRole('button', { name: 'file' }));
    await waitFor(() => expect(last(requests).get('path')).toBe('/etc/ssh'));
    expect(last(requests).has('folder')).toBe(false);
  });

  it('refuses a path that is not a full path, without sending it', async () => {
    const requests = mockApi([]);
    renderPage();
    await screen.findByText(/No file changes in this period/);
    await userEvent.type(screen.getByRole('textbox', { name: 'Folder' }), 'etc/ssh');
    expect(await screen.findByRole('alert')).toHaveTextContent(/full path/);
    expect(requests.every((p) => !p.has('folder'))).toBe(true);
  });

  it('keeps the change-type filter while a change is open, and after closing it', async () => {
    const change = makeChange();
    const requests = mockApi([change]);
    renderPage('/fim?change=modified');
    await userEvent.click(
      await screen.findByRole('button', { name: /Content: \/etc\/ssh\/sshd_config/ }),
    );
    const drawer = await screen.findByRole('dialog');
    expect(urlText()).toContain('change=modified');
    expect(urlText()).toContain(`open=${change.id}`);

    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    expect(urlText()).toBe('?change=modified');
    expect(requests.every((p) => p.get('change') === 'modified')).toBe(true);
  });

  it('tells apart two values of one registry key', async () => {
    const path = 'HKEY_LOCAL_MACHINE\\System\\Services\\W32Time';
    mockApi([makeChange({ path, valueName: 'High' }), makeChange({ path, valueName: 'Low' })]);
    renderPage();
    const table = await screen.findByRole('table', { name: 'File changes' });
    await userEvent.click(await within(table).findByRole('button', { name: /2 changes under/ }));
    expect(within(table).getByText('High')).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: /W32Time, value Low on/ }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Low')).toBeInTheDocument();
  });

  it("folds one key's changes in the same minute into a row that expands", async () => {
    const key = 'HKEY_LOCAL_MACHINE\\System\\Services\\W32Time';
    const time = '2026-12-14T05:20:10Z';
    mockApi([
      makeChange({ path: key, valueName: 'High', time }),
      makeChange({ path: key, valueName: 'Low', time: '2026-12-14T05:20:40Z', change: 'added' }),
      makeChange({ path: key, valueName: 'Later', time: '2026-12-14T05:25:00Z' }),
      makeChange({ path: '/etc/hosts', time }),
      makeChange({ path: '/etc/hosts', time }),
    ]);
    renderPage();
    const table = await screen.findByRole('table', { name: 'File changes' });
    const group = await within(table).findByRole('button', { name: /2 changes under/ });
    expect(group).toHaveAttribute('aria-expanded', 'false');
    expect(within(table).queryByText('High')).not.toBeInTheDocument();
    // Another minute, and ordinary files, are not folded away.
    expect(within(table).getByText('Later')).toBeInTheDocument();
    expect(within(table).getAllByText('hosts')).toHaveLength(2);

    group.focus();
    await userEvent.keyboard('{Enter}');
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(within(table).getByText('High')).toBeInTheDocument();
    expect(within(table).getByText('Low')).toBeInTheDocument();
  });

  it.each([
    ['High', 'value', 'Registry value change'],
    [null, 'key', 'Registry key change'],
  ])('speaks of the registry, not a file (value %s)', async (valueName, noun, label) => {
    const change = makeChange({
      path: 'HKEY_LOCAL_MACHINE\\System\\Services\\W32Time',
      valueName,
      diff: null,
    });
    mockApi([change]);
    renderPage(`/fim?open=${change.id}`);
    const drawer = await screen.findByRole('dialog', { name: label });
    expect(
      await within(drawer).findByRole('button', { name: 'Every change to this key' }),
    ).toBeInTheDocument();
    expect(drawer).toHaveTextContent(`The changed data of this registry ${noun} wasn't recorded`);
    expect(drawer).not.toHaveTextContent(/Linux|config files|this file/);
  });

  it('leads with SHA-256, folds the other hashes away, and copies a hash', async () => {
    const user = userEvent.setup();
    const change = makeChange();
    mockApi([change]);
    renderPage(`/fim?open=${change.id}`);
    const drawer = await screen.findByRole('dialog');
    const table = await within(drawer).findByRole('table');
    expect(within(table).getByText('SHA-256')).toBeInTheDocument();
    expect(within(table).queryByText('MD5')).not.toBeInTheDocument();
    expect(within(table).getByText('aaaa1111')).not.toHaveClass('line-through');

    // Plain HTTP (not a secure context): the older copy command, from a hidden textarea.
    let copied = '';
    document.execCommand = () => {
      copied = (document.body.querySelector('textarea') as HTMLTextAreaElement).value;
      return true;
    };
    await user.click(within(table).getByRole('button', { name: 'Copy SHA-256 before' }));
    expect(copied).toBe('aaaa1111');

    await user.click(within(drawer).getByRole('button', { name: 'Show MD5 and SHA-1' }));
    expect(within(table).getByText('MD5')).toBeInTheDocument();
    expect(within(table).getByText('SHA-1')).toBeInTheDocument();
  });

  it('shows the clock time, with the date for older days and the age on hover', async () => {
    const today = new Date();
    today.setHours(0, 0, 5, 0);
    mockApi([
      makeChange({ path: '/etc/today', time: today.toISOString() }),
      makeChange({ path: '/etc/older', time: new Date(2026, 0, 3, 11, 50, 24).toISOString() }),
    ]);
    renderPage('/fim?range=30d');
    const table = await screen.findByRole('table', { name: 'File changes' });
    expect(await within(table).findByText('00:00:05')).toHaveAttribute(
      'title',
      expect.stringContaining('ago'),
    );
    expect(within(table).getByText('Jan 3, 11:50:24')).toBeInTheDocument();
  });

  it('leaves rows their columns, and opens them from a button by keyboard', async () => {
    mockApi([makeChange()]);
    renderPage();
    const open = await screen.findByRole('button', { name: /Open details/ });
    const row = open.closest('tr') as HTMLElement;
    expect(row).not.toHaveAttribute('aria-label');
    expect(row).not.toHaveAttribute('tabindex');
    expect(screen.getByRole('button', { name: '24h' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '7d' })).toHaveAttribute('aria-pressed', 'false');

    open.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('opens a change with before and after, and the changed lines', async () => {
    const change = makeChange();
    mockApi([change]);
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: /Content: \/etc\/ssh\/sshd_config/ }),
    );
    const drawer = await screen.findByRole('dialog');
    const table = await within(drawer).findByRole('table');
    const sizeRow = within(table).getByText('Size').closest('tr') as HTMLElement;
    expect(within(sizeRow).getByText('2.0 KB')).toBeInTheDocument(); // before
    expect(within(sizeRow).getByText('3.2 KB')).toBeInTheDocument(); // after
    // Only what changed is listed: permissions and owner didn't.
    expect(within(table).queryByText('Permissions')).not.toBeInTheDocument();
    expect(within(drawer).getByRole('region', { name: 'Changed lines' })).toHaveTextContent(
      '# siemple fim test',
    );
    expect(within(drawer).getByText('Not recorded on this host')).toBeInTheDocument();
    expect(urlText()).toContain(`open=${change.id}`);

    await userEvent.click(
      within(drawer).getByRole('button', { name: 'Every change to this file' }),
    );
    await waitFor(() => expect(urlText()).toContain('path=%2Fetc%2Fssh%2Fsshd_config'));
  });

  it("says when content is withheld, and shows who changed a file when it's known", async () => {
    const withheld = makeChange({ path: '/etc/app/secret.conf', diff: { kind: 'withheld' } });
    const byAlice = makeChange({
      path: '/etc/sudoers',
      who: { user: 'root', loginUser: 'alice', process: '/usr/bin/vim', processId: 2314 },
    });
    mockApi([withheld, byAlice]);
    renderPage(`/fim?open=${withheld.id}`);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText(/never leaves the host/)).toBeInTheDocument();

    renderPage(`/fim?open=${byAlice.id}`);
    const drawers = await screen.findAllByRole('dialog');
    const second = drawers.at(-1) as HTMLElement;
    expect(await within(second).findByText(/logged in as alice/)).toBeInTheDocument();
    expect(within(second).getByText(/\/usr\/bin\/vim · PID 2314/)).toBeInTheDocument();
  });

  it("shows a deleted file's last state, without a before column", async () => {
    const gone = makeChange({ path: '/etc/old.conf', change: 'deleted', before: {}, diff: null });
    mockApi([gone]);
    renderPage(`/fim?open=${gone.id}`);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('The file as it last was')).toBeInTheDocument();
    expect(within(drawer).queryByText('Before')).not.toBeInTheDocument();
  });
});
