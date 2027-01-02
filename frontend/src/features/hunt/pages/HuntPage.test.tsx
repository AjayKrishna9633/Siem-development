import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore, type Permission } from '@/features/auth';
import type { IEvent, IEventPage } from '@/features/events';
import { makeDetail, makeEvent } from '@/features/events/test-fixtures.ts';
import type { IHuntQuery } from '../types/hunt.types.ts';
import { huntToParams } from '../utils/hunt.ts';
import { HuntPage } from './HuntPage.tsx';

const user = userEvent.setup({ delay: null });
const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });
const refuse = (status: number, message: string, data: unknown = null) =>
  HttpResponse.json({ statusCode: status, message, data }, { status });
const found = (...items: IEvent[]): IEventPage => ({ items, nextCursor: null });
const named = (description: string) => makeEvent({ rule: { ...makeEvent().rule, description } });

// Answers searches with `answer`, and records them.
const mockApi = (answer: (query: IHuntQuery, n: number) => Response, details: IEvent[] = []) => {
  const sent: IHuntQuery[] = [];
  server.use(
    http.post('*/api/hunts/search', async ({ request }) => {
      sent.push((await request.json()) as IHuntQuery);
      return answer(sent.at(-1)!, sent.length);
    }),
    http.get('*/api/events/:id', ({ params }) => {
      const event = details.find((e) => e.id === params['id']);
      return event ? ok(makeDetail(event)) : refuse(404, 'No such event');
    }),
  );
  return sent;
};

const Outside: React.FC = () => {
  const navigate = useNavigate();
  const { pathname, search: query } = useLocation();
  return (
    <>
      <output data-testid="path">{pathname}</output>
      <output data-testid="url">{query}</output>
      <button onClick={() => navigate(-1)}>Go back</button>
      <Link to="/hunt">Empty hunt</Link>
    </>
  );
};
const url = () => new URLSearchParams(screen.getByTestId('url').textContent ?? '');
const renderAt = (query = '') =>
  render(
    <MemoryRouter initialEntries={[`/hunt?${query}`]}>
      <Routes>
        <Route path="/hunt" element={<HuntPage />} />
      </Routes>
      <Outside />
    </MemoryRouter>,
  );

const signInAs = (...permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't2_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });
afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

const LEVEL = { field: 'rule_level', op: 'gte', value: 5 } as const;
const link = (value = 5) =>
  huntToParams({ conditions: [{ ...LEVEL, value }], range: '7d' }).toString();
const search = () => user.click(screen.getByRole('button', { name: 'Search' }));
const fill = async (label: string, text: string) => {
  await user.clear(screen.getByLabelText(label));
  await user.type(screen.getByLabelText(label), text);
};
const DAY = 86_400_000;

describe('HuntPage', () => {
  it('searches only when asked, for the last 7 days', async () => {
    const sent = mockApi(() => ok(found(named('Found it'))));
    renderAt();
    expect(screen.getByText('Searches events Wazuh recorded (level 3 and above).')).toBeVisible();
    await fill('Condition 1 value', '5710');
    await user.type(screen.getByLabelText(/^Text/), 'root');
    expect(screen.getByText('Set the conditions, then search.')).toBeVisible();
    expect(sent).toHaveLength(0);

    await search();
    expect(await screen.findByText('Found it')).toBeVisible();
    expect(sent).toHaveLength(1);
    const { from, ...rest } = sent[0]!;
    expect(rest).toEqual({
      conditions: [{ field: 'rule_id', op: 'equals', value: '5710' }],
      q: 'root',
      limit: 50,
    });
    const ago = Date.now() - Date.parse(from ?? '');
    expect(ago).toBeGreaterThanOrEqual(7 * DAY);
    expect(ago).toBeLessThan(7 * DAY + 60_000);
    expect(url().get('q')).toBe('root');
    // The agent, though it can't be clicked to filter.
    const table = screen.getByRole('table', { name: 'Events' });
    expect(within(table).getByText('web-01')).toBeVisible();
    expect(within(table).queryByRole('button', { name: 'web-01' })).not.toBeInTheDocument();
  });

  it('keeps the results after an edit, and says they are old', async () => {
    const sent = mockApi(() => ok(found(named('Found it'))));
    renderAt(link());
    await screen.findByText('Found it');
    await fill('Condition 1 value', '9');
    expect(screen.getByText(/You changed the hunt/)).toBeVisible();
    expect(screen.getByText('Found it')).toBeVisible();
    expect(sent).toHaveLength(1);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.conditions).toEqual([{ ...LEVEL, value: 9 }]);
    expect(screen.queryByText(/You changed the hunt/)).not.toBeInTheDocument();
  });

  it('runs a shared link, and fills the form from it', async () => {
    const sent = mockApi(() => ok(found()));
    renderAt(link());
    expect(await screen.findByText(/No events match this hunt/)).toBeVisible();
    expect(sent[0]?.conditions).toEqual([LEVEL]);
    expect(screen.getByLabelText('Condition 1 field')).toHaveValue('rule_level');
    expect(screen.getByLabelText('Condition 1 value')).toHaveValue('5');
  });

  it('does not run a link that lost a condition, until searched', async () => {
    const sent = mockApi(() => ok(found()));
    const conditions = [LEVEL, { field: 'gone', op: 'equals', value: 'x' }];
    renderAt(new URLSearchParams({ conditions: JSON.stringify(conditions) }).toString());
    expect(screen.getByText(/Part of this link wasn't valid/)).toBeVisible();
    expect(screen.getByLabelText('Condition 1 value')).toHaveValue('5');
    expect(screen.queryByLabelText('Condition 2 value')).not.toBeInTheDocument();
    expect(sent).toHaveLength(0);
    await search();
    await screen.findByText(/No events match this hunt/);
    expect(sent).toHaveLength(1);
    expect(screen.queryByText(/Part of this link/)).not.toBeInTheDocument();
  });

  it('marks a time range in a link that ends before it starts', async () => {
    const sent = mockApi(() => ok(found()));
    renderAt(`${link()}&range=custom&from=2026-12-05T00:00:00Z&to=2026-12-01T00:00:00Z`);
    expect(screen.getByText('The start of the range must be before its end.')).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  it('marks what is missing without searching', async () => {
    const sent = mockApi(() => ok(found()));
    renderAt();
    await user.type(screen.getByLabelText(/^Text/), 'ab');
    await search();
    expect(screen.getByText('Enter a value')).toBeVisible();
    expect(screen.getByText(/Type at least 3 characters/)).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Check the marked fields.');
    expect(sent).toHaveLength(0);
  });

  it('refuses a hunt that is too long for a link', async () => {
    const sent = mockApi(() => ok(found()));
    renderAt();
    await user.selectOptions(screen.getByLabelText('Condition 1 test'), 'in');
    await user.click(screen.getByLabelText('Condition 1 values'));
    await user.paste(Array.from({ length: 900 }, (_, i) => 10_000 + i).join(' '));
    await search();
    expect(screen.getByRole('alert')).toHaveTextContent('too long for a link');
    expect(sent).toHaveLength(0);
  });

  it('pages, and starts over when the same hunt is searched again', async () => {
    const sent = mockApi(({ cursor }) =>
      ok({ items: [named(cursor ?? 'first')], nextCursor: cursor ? null : 'second' }),
    );
    renderAt(link());
    await screen.findByText('first');
    await user.click(screen.getByRole('button', { name: 'Older' }));
    await screen.findByText('second');
    expect(screen.getByText('Page 2 · 1 event')).toBeVisible();
    await search();
    await screen.findByText('first');
    expect(screen.getByText('Page 1 · 1 event')).toBeVisible();
    expect(sent.map((s) => s.cursor)).toEqual([undefined, 'second', undefined]);
  });

  it('shows a refusal at its condition until that is edited', async () => {
    mockApi(() =>
      refuse(400, 'Validation failed', [
        { field: 'conditions.0.value', message: 'This value has the wrong form' },
      ]),
    );
    renderAt(link());
    const form = screen.getByRole('form', { name: 'Hunt' });
    expect(await within(form).findByText('This value has the wrong form')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Check the marked fields');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    await fill('Condition 1 value', '6');
    expect(within(form).queryByText('This value has the wrong form')).not.toBeInTheDocument();
  });

  it('says when it took too long, and forgets that on the next search', async () => {
    const message = 'This search took too long. Narrow the conditions or time range';
    mockApi((_, n) => (n === 1 ? refuse(422, message) : ok(found(named('Found it')))));
    renderAt(link());
    expect(await screen.findByText(message)).toBeVisible();
    await user.click(screen.getByRole('button', { name: '24h' }));
    await search();
    expect(await screen.findByText('Found it')).toBeVisible();
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(url().get('range')).toBe('24h');
  });

  it('opens an event without searching again, and keeps it in the URL', async () => {
    const event = named('Found it');
    const sent = mockApi(() => ok(found(event)), [event]);
    renderAt(link());
    await user.click(await screen.findByText('Found it'));
    expect(await screen.findByText(/Invalid user nobody8/)).toBeVisible();
    expect(url().get('event')).toBe(event.id);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(url().has('event')).toBe(false));
    expect(url().get('conditions')).not.toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('follows Back and other links', async () => {
    const sent = mockApi(({ conditions }) => ok(found(named(`level ${conditions[0]?.value}`))));
    renderAt(link(5));
    await screen.findByText('level 5');
    await fill('Condition 1 value', '9');
    await search();
    await screen.findByText('level 9');
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    await screen.findByText('level 5');
    expect(screen.getByLabelText('Condition 1 value')).toHaveValue('5');
    await user.click(screen.getByRole('link', { name: 'Empty hunt' }));
    expect(await screen.findByText('Set the conditions, then search.')).toBeVisible();
    expect(screen.getByLabelText('Condition 1 value')).toHaveValue('');
    expect(sent).toHaveLength(3);
  });

  it('starts a custom range from the one before', async () => {
    const sent = mockApi(() => ok(found()));
    renderAt(link());
    await screen.findByText(/No events match/);
    await user.click(screen.getByRole('button', { name: 'custom' }));
    await search();
    await waitFor(() => expect(sent).toHaveLength(2));
    const { from, to } = sent[1]!;
    expect(Date.parse(to!) - Date.parse(from!)).toBe(7 * DAY);
  });
});

describe('Save as rule', () => {
  const saveAsRule = () => screen.getByRole('button', { name: 'Save as rule' });

  it('is offered only to people who can edit rules', async () => {
    mockApi(() => ok(found(named('Found it'))));
    signInAs('alerts.view');
    renderAt(link());
    await screen.findByText('Found it');
    expect(screen.queryByRole('button', { name: 'Save as rule' })).not.toBeInTheDocument();
  });

  it('opens the rule form with the hunt, and Back returns to it', async () => {
    mockApi(() => ok(found(named('Found it'))));
    signInAs('alerts.view', 'rules.edit');
    renderAt(`${link()}&q=root`);
    await screen.findByText('Found it');
    await user.click(saveAsRule());
    expect(screen.getByTestId('path')).toHaveTextContent('/rules');
    expect(Object.fromEntries(url())).toEqual({
      rule: 'new',
      conditions: JSON.stringify([LEVEL]),
      text: 'root',
    });
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(await screen.findByText('Found it')).toBeVisible();
  });

  it('waits for a search, and for a new one after an edit', async () => {
    mockApi(() => ok(found(named('Found it'))));
    signInAs('alerts.view', 'rules.edit');
    renderAt();
    expect(screen.queryByRole('button', { name: 'Save as rule' })).not.toBeInTheDocument();
    await fill('Condition 1 value', '5710');
    await search();
    await screen.findByText('Found it');
    expect(saveAsRule()).toBeEnabled();
    await fill('Condition 1 value', '5712');
    expect(saveAsRule()).toBeDisabled();
    await search();
    await waitFor(() => expect(saveAsRule()).toBeEnabled());
  });

  it('is off for a hunt the server refused', async () => {
    mockApi(() =>
      refuse(400, 'Validation failed', [{ field: 'conditions.0.value', message: 'Wrong form' }]),
    );
    signInAs('alerts.view', 'rules.edit');
    renderAt(link());
    await screen.findByText('Wrong form');
    expect(saveAsRule()).toBeDisabled();
  });
});
