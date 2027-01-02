import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore, type Permission } from '@/features/auth';
import { makeEvent } from '@/features/events/test-fixtures.ts';
import type { IHunt, IHuntQuery, ISavedHunt, ISavedHuntContents } from '../types/hunt.types.ts';
import { huntToParams } from '../utils/hunt.ts';
import { HuntPage } from './HuntPage.tsx';

const user = userEvent.setup({ delay: null });
const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });
const refuse = (status: number, code: string, message: string) =>
  HttpResponse.json({ statusCode: status, code, message, data: null }, { status });

const LEVEL = { field: 'rule_level', op: 'gte', value: 5 } as const;
const id = (n: number) => `7a000000-0000-4000-8000-00000000000${n}`;
const ME = { id: 'me', name: 'me' };
const OTHER = { id: 'other', name: 'Robin' };
const make = (n: number, patch: Partial<ISavedHunt> = {}): ISavedHunt => ({
  id: id(n),
  name: `Hunt ${n}`,
  conditions: [{ field: 'rule_id', op: 'in', value: ['5710', '5712'] }],
  q: null,
  range: '24h',
  shared: false,
  owner: ME,
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:00:00.000Z',
  ...patch,
});

interface IWrite {
  method: string;
  path: string;
  body?: ISavedHuntContents;
}

// A small server: it keeps what is saved, and refuses a name that is taken.
const mockApi = (hunts: ISavedHunt[] = []) => {
  const state = { hunts, writes: [] as IWrite[], searches: [] as IHuntQuery[], lists: 0 };
  const next = { refusal: null as Response | null };
  const write = async (request: Request, answer: (body: ISavedHuntContents) => Response) => {
    const text = await request.text();
    const body = text ? (JSON.parse(text) as ISavedHuntContents) : undefined;
    const path = new URL(request.url).pathname.replace('/api/hunts/saved', '');
    state.writes.push({ method: request.method, path, ...(body && { body }) });
    const { refusal } = next;
    next.refusal = null;
    return refusal ?? answer(body as ISavedHuntContents);
  };
  const nameTaken = (name: string, except?: string) =>
    state.hunts.some((h) => h.owner.id === 'me' && h.name === name && h.id !== except);
  const taken = () =>
    refuse(409, 'SAVED_HUNT_NAME_TAKEN', 'You already have a hunt with this name');
  const change = (huntId: unknown, patch: Partial<ISavedHunt>) => {
    state.hunts = state.hunts.map((h) => (h.id === huntId ? { ...h, ...patch } : h));
    return ok(null);
  };
  server.use(
    http.post('*/api/hunts/search', async ({ request }) => {
      state.searches.push((await request.json()) as IHuntQuery);
      return ok({ items: [makeEvent()], nextCursor: null });
    }),
    http.get('*/api/hunts/saved', () => {
      state.lists += 1;
      const { refusal } = next;
      next.refusal = null;
      return refusal ?? ok(state.hunts);
    }),
    http.post('*/api/hunts/saved', ({ request }) =>
      write(request, (body) => {
        if (nameTaken(body.name)) return taken();
        state.hunts = [...state.hunts, make(9, body)];
        return ok(null);
      }),
    ),
    http.put('*/api/hunts/saved/:id', ({ request, params }) =>
      write(request, (body) =>
        nameTaken(body.name, String(params['id'])) ? taken() : change(params['id'], body),
      ),
    ),
    http.post('*/api/hunts/saved/:id/unshare', ({ request, params }) =>
      write(request, () => {
        state.hunts = state.hunts.filter((h) => h.id !== params['id']);
        return ok(null);
      }),
    ),
    http.delete('*/api/hunts/saved/:id', ({ request, params }) =>
      write(request, () => {
        state.hunts = state.hunts.filter((h) => h.id !== params['id']);
        return ok(null);
      }),
    ),
  );
  return { state, next };
};

const signInAs = (...permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't1_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });
beforeEach(() => signInAs('alerts.view'));
afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

const Address: React.FC = () => <output data-testid="url">{useLocation().search}</output>;
const url = () => screen.getByTestId('url').textContent;
const linkTo = (hunt: IHunt) => `?${huntToParams(hunt)}`;
const renderAt = (query = '') =>
  render(
    <MemoryRouter initialEntries={[`/hunt${query}`]}>
      <Routes>
        <Route path="/hunt" element={<HuntPage />} />
      </Routes>
      <Address />
    </MemoryRouter>,
  );

const click = async (name: string | RegExp, within_?: HTMLElement) =>
  user.click((within_ ? within(within_) : screen).getByRole('button', { name }));
const SEARCHED: IHunt = { conditions: [LEVEL], q: 'root', range: '30d' };
// The dialog for a hunt that was just searched.
const openDialog = async (hunt: IHunt = SEARCHED) => {
  renderAt(linkTo(hunt));
  await screen.findByRole('table', { name: 'Events' });
  await click('Save hunt');
  return screen.getByRole('dialog', { name: 'Save hunt' });
};
const openList = async () => {
  await click('Saved hunts');
  return screen.getByRole('dialog', { name: 'Saved hunts' });
};
const item = (name: string) => screen.findByRole('listitem', { name });

describe('saving a hunt', () => {
  it('keeps what was searched, private unless shared', async () => {
    const { state } = mockApi();
    const dialog = await openDialog();
    expect(dialog).toHaveTextContent('administrators can read that');
    expect(within(dialog).queryByLabelText(/^Time range/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Name/), '  Root logins ');
    await click('Save', dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(state.writes).toEqual([
      {
        method: 'POST',
        path: '',
        body: { name: 'Root logins', conditions: [LEVEL], q: 'root', range: '30d', shared: false },
      },
    ]);
  });

  it('can share it, and sends no text when there was none', async () => {
    const { state } = mockApi();
    const dialog = await openDialog({ conditions: [LEVEL], range: '7d' });
    await user.type(screen.getByLabelText(/^Name/), 'High levels');
    await user.click(screen.getByRole('switch', { name: 'Share with the team' }));
    expect(dialog).toHaveTextContent('Everyone can open it. Only you can change it.');
    await click('Save', dialog);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0]?.body).toMatchObject({ q: null, shared: true });
  });

  it('asks for one of the ranges instead of fixed dates, and says why', async () => {
    const { state } = mockApi();
    const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
    const dialog = await openDialog({
      conditions: [LEVEL],
      range: 'custom',
      from: day(3),
      to: day(1),
    });
    expect(dialog).toHaveTextContent("Fixed dates can't be saved");
    await user.type(screen.getByLabelText(/^Name/), 'x');
    expect(within(dialog).getByLabelText(/^Time range/)).toHaveValue('7d');
    await user.selectOptions(within(dialog).getByLabelText(/^Time range/), '24h');
    await click('Save', dialog);
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0]?.body?.range).toBe('24h');
  });

  it('needs a name', async () => {
    const { state } = mockApi();
    const dialog = await openDialog();
    await user.type(screen.getByLabelText(/^Name/), '  ');
    await click('Save', dialog);
    expect(dialog).toHaveTextContent('Enter a name');
    expect(state.writes).toEqual([]);
  });

  it('asks before it replaces one of the same name, and says if that stops sharing', async () => {
    const { state } = mockApi([
      make(2, { name: 'Root logins', owner: OTHER, shared: true }),
      make(1, { name: 'Root logins', shared: true }),
    ]);
    const dialog = await openDialog();
    await user.type(screen.getByLabelText(/^Name/), 'Root logins');
    await click('Save', dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You already have a hunt with this name. Replace it with this one? It will no longer be shared.',
    );
    await user.click(screen.getByRole('switch', { name: 'Share with the team' }));
    expect(within(dialog).getByRole('alert')).not.toHaveTextContent('shared');
    expect(state.writes).toHaveLength(1);
    await click('Replace', dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(state.writes[1]).toMatchObject({
      method: 'PUT',
      path: `/${id(1)}`,
      body: { conditions: [LEVEL], q: 'root', shared: true },
    });
  });

  it('forgets about replacing once the name is changed', async () => {
    const { state } = mockApi([make(1, { name: 'A' })]);
    const dialog = await openDialog();
    await user.type(screen.getByLabelText(/^Name/), 'A');
    await click('Save', dialog);
    await within(dialog).findByRole('button', { name: 'Replace' });
    await user.type(screen.getByLabelText(/^Name/), 'B');
    await click('Save', dialog);
    await waitFor(() => expect(state.writes).toHaveLength(2));
    expect(state.writes[1]).toMatchObject({ method: 'POST', body: { name: 'AB' } });
  });

  it('shows why it was refused, and keeps the name', async () => {
    const { next } = mockApi();
    const dialog = await openDialog();
    await user.type(screen.getByLabelText(/^Name/), 'x');
    const message = 'You already have 50 saved hunts. Delete one before adding another';
    next.refusal = refuse(409, 'SAVED_HUNT_LIMIT', message);
    await click('Save', dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText(/^Name/)).toHaveValue('x');
  });

  it('waits for a search after an edit', async () => {
    mockApi();
    renderAt();
    expect(screen.queryByRole('button', { name: 'Save hunt' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Condition 1 value'), '5710');
    await click('Search');
    await screen.findByRole('table', { name: 'Events' });
    expect(screen.getByRole('button', { name: 'Save hunt' })).toBeEnabled();
    await user.type(screen.getByLabelText('Condition 1 value'), '1');
    expect(screen.getByRole('button', { name: 'Save hunt' })).toBeDisabled();
  });
});

describe('the saved hunts', () => {
  const TEAM = make(2, { name: 'Team hunt', owner: OTHER, shared: true, q: 'root' });

  it('are split in mine and team, and read as words', async () => {
    mockApi([make(1), make(3, { name: 'Mine, shared', shared: true }), TEAM]);
    renderAt();
    await openList();
    expect(await item('Hunt 1')).toHaveTextContent('Wazuh rule is 5710 or 5712');
    expect(await item('Hunt 1')).toHaveTextContent('Last 24 hours · You');
    expect(await item('Mine, shared')).toHaveTextContent('Shared');
    expect(screen.queryByRole('listitem', { name: 'Team hunt' })).not.toBeInTheDocument();
    await click('team');
    expect(await item('Team hunt')).toHaveTextContent('text “root”');
    expect(await item('Team hunt')).toHaveTextContent('Robin');
    expect(await item('Mine, shared')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Hunt 1' })).not.toBeInTheDocument();
  });

  it('open as the same link a search makes, and run', async () => {
    const { state } = mockApi([TEAM]);
    renderAt();
    await openList();
    await click('team');
    await user.click(await screen.findByRole('button', { name: 'Team hunt' }));
    await screen.findByRole('table', { name: 'Events' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(url()).toBe(linkTo({ conditions: TEAM.conditions, q: 'root', range: '24h' }));
    expect(screen.getByLabelText(/^Text/)).toHaveValue('root');
    expect(state.searches).toHaveLength(1);
    expect(state.searches[0]).toMatchObject({ conditions: TEAM.conditions, q: 'root' });
  });

  it('replace edits in the form, also when that hunt was the last search', async () => {
    const { state } = mockApi([make(1)]);
    renderAt(linkTo({ conditions: make(1).conditions, range: '24h' }));
    await screen.findByRole('table', { name: 'Events' });
    await user.type(screen.getByLabelText(/^Text/), 'edited');
    await openList();
    await user.click(await screen.findByRole('button', { name: 'Hunt 1' }));
    await waitFor(() => expect(state.searches).toHaveLength(2));
    expect(screen.getByLabelText(/^Text/)).toHaveValue('');
    expect(screen.queryByText(/You changed the hunt/)).not.toBeInTheDocument();
  });

  it("can't be changed by others, and only people who curate rules can stop sharing one", async () => {
    mockApi([TEAM]);
    const page = renderAt();
    await openList();
    await click('team');
    expect(within(await item('Team hunt')).getAllByRole('button')).toHaveLength(1);
    page.unmount();

    signInAs('alerts.view', 'rules.edit');
    const { state } = mockApi([TEAM]);
    renderAt();
    await openList();
    await click('team');
    await click('Stop sharing', await item('Team hunt'));
    const dialog = screen.getByRole('dialog', { name: 'Stop sharing Team hunt?' });
    expect(dialog).toHaveTextContent('Robin keeps it');
    await click('Stop sharing', dialog);
    expect(await screen.findByText('Nobody has shared a hunt yet.')).toBeInTheDocument();
    expect(state.writes).toEqual([{ method: 'POST', path: `/${TEAM.id}/unshare` }]);
  });

  it('can be renamed and shared without touching what they search', async () => {
    const mine = make(1, { q: 'root' });
    const { state } = mockApi([mine]);
    renderAt();
    await openList();
    await click('Rename or share', await item('Hunt 1'));
    const dialog = screen.getByRole('dialog', { name: 'Rename or share' });
    await user.clear(screen.getByLabelText(/^Name/));
    await user.type(screen.getByLabelText(/^Name/), 'Renamed');
    await user.click(screen.getByRole('switch', { name: 'Share with the team' }));
    await click('Save', dialog);
    expect(await item('Renamed')).toHaveTextContent('Shared');
    const { conditions, q, range } = mine;
    expect(state.writes).toEqual([
      {
        method: 'PUT',
        path: `/${id(1)}`,
        body: { name: 'Renamed', conditions, q, range, shared: true },
      },
    ]);
  });

  it('never replace another hunt when renamed to its name', async () => {
    const { state } = mockApi([make(1), make(3)]);
    renderAt();
    await openList();
    await click('Rename or share', await item('Hunt 1'));
    const dialog = screen.getByRole('dialog', { name: 'Rename or share' });
    await user.clear(screen.getByLabelText(/^Name/));
    await user.type(screen.getByLabelText(/^Name/), 'Hunt 3');
    await click('Save', dialog);
    expect(
      await within(dialog).findByText('You already have a hunt with this name'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Replace' })).not.toBeInTheDocument();
    expect(state.writes).toHaveLength(1);
  });

  it('are deleted only after asking', async () => {
    const { state } = mockApi([make(1, { shared: true })]);
    renderAt();
    await openList();
    await click('Delete', await item('Hunt 1'));
    const dialog = screen.getByRole('dialog', { name: 'Delete Hunt 1?' });
    expect(dialog).toHaveTextContent("can't be undone. The team loses it too.");
    await click('Cancel', dialog);
    expect(state.writes).toEqual([]);
    await click('Delete', await item('Hunt 1'));
    await click('Delete', screen.getByRole('dialog', { name: 'Delete Hunt 1?' }));
    expect(await screen.findByText(/No saved hunts yet/)).toBeInTheDocument();
    expect(state.writes).toEqual([{ method: 'DELETE', path: `/${id(1)}` }]);
  });

  it('load again after a change that failed', async () => {
    const { state, next } = mockApi([make(1)]);
    renderAt();
    await openList();
    await click('Delete', await item('Hunt 1'));
    next.refusal = refuse(404, 'SAVED_HUNT_NOT_FOUND', 'This saved hunt does not exist');
    state.hunts = [];
    await click('Delete', screen.getByRole('dialog', { name: 'Delete Hunt 1?' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This saved hunt does not exist');
    expect(await screen.findByText(/No saved hunts yet/)).toBeInTheDocument();
  });

  it('can be tried again when they fail to load', async () => {
    const { next } = mockApi([make(1)]);
    next.refusal = refuse(500, 'INTERNAL_ERROR', 'Something went wrong');
    renderAt();
    await openList();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    await click('Try again');
    expect(await item('Hunt 1')).toBeInTheDocument();
  });
});
