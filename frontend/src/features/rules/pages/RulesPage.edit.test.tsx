import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore, type Permission } from '@/features/auth';
import { RulesPage } from './RulesPage.tsx';
import {
  ACCOUNT_RULE,
  BUILTINS,
  CUSTOM_AUDIT_RULE,
  CUSTOM_RULE,
  LOGIN_RULE,
  SSH_RULE,
  WINDOWS_RULE,
} from '../test-fixtures.ts';
import type { IRule } from '../types/rule.types.ts';
import { newRulePath } from '../utils/links.ts';

const T1: Permission[] = ['alerts.view', 'alerts.triage'];
const T2: Permission[] = [...T1, 'rules.edit'];
const ADMIN: Permission[] = [...T2, 'audit.view'];

const ok = <T,>(data: T) => HttpResponse.json({ statusCode: 200, message: 'ok', data });
const fail = (status: number, code: string, message: string, data: unknown = null) =>
  HttpResponse.json({ statusCode: status, message, code, data }, { status });

const signInAs = (permissions: Permission[]) =>
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't2_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });

interface IWrite {
  method: string;
  path: string;
  body: Record<string, unknown>;
}

// A small server: versions, archived rules and the 409s that depend on them.
const mockApi = (rules: IRule[]) => {
  const state = { rules, writes: [] as IWrite[], next: null as Response | null };
  const change = async (request: Request, id: string, patch: (body: object) => Partial<IRule>) => {
    const body = (await request.json()) as Record<string, unknown>;
    state.writes.push({ method: request.method, path: new URL(request.url).pathname, body });
    const refusal = state.next;
    state.next = null;
    if (refusal) return refusal;
    const rule = state.rules.find((r) => r.id === id)!;
    if (rule.archivedAt) return fail(409, 'RULE_ARCHIVED', 'This rule is archived');
    if (rule.version !== body['version']) return fail(409, 'RULE_CHANGED_ELSEWHERE', 'Stale');
    const after = { ...rule, ...patch(body), version: rule.version + 1 };
    state.rules = state.rules.map((r) => (r.id === id ? after : r));
    return ok(after);
  };
  server.use(
    http.get('*/api/rules', ({ request }) => {
      const archived = new URL(request.url).searchParams.get('archived') === 'true';
      return ok(state.rules.filter((r) => (r.archivedAt !== null) === archived));
    }),
    http.get('*/api/rules/:id', ({ params }) => ok(state.rules.find((r) => r.id === params['id']))),
    http.post('*/api/rules', async ({ request }) => {
      const body = (await request.json()) as Partial<IRule>;
      state.writes.push({ method: 'POST', path: '/api/rules', body });
      const refusal = state.next;
      state.next = null;
      if (refusal) return refusal;
      const created = { ...CUSTOM_RULE, ...body, version: 0, lastFiredAt: null };
      state.rules = [...state.rules, created];
      return ok(created);
    }),
    http.put('*/api/rules/:id', ({ request, params }) =>
      change(request, String(params['id']), (body) => body),
    ),
    http.post('*/api/rules/:id/:action', ({ request, params }) =>
      change(request, String(params['id']), () => {
        if (params['action'] === 'archive')
          return { enabled: false, archivedAt: '2026-12-26T14:00:00.000Z' };
        return { enabled: params['action'] === 'enable' };
      }),
    ),
  );
  return state;
};

const Address: React.FC = () => <output data-testid="address">{useLocation().search}</output>;

const renderPage = (path = '/rules') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/rules" element={<RulesPage />} />
      </Routes>
      <Address />
    </MemoryRouter>,
  );

const user = userEvent.setup({ delay: null });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
// Some buttons are disabled until the page has loaded, and clicking them then does nothing.
const click = async (name: string | RegExp) => {
  await waitFor(() => expect(button(name)).toBeEnabled());
  await user.click(button(name));
};
const retype = async (label: string | RegExp, text: string) => {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, text);
};
const openForm = async (rule: IRule) => {
  renderPage(`/rules?rule=${rule.id}`);
  await click('Edit');
  await screen.findByRole('region', { name: 'This rule in words' }, { timeout: 5000 });
};

beforeEach(() => signInAs(T2));
afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

describe('what each role is offered', () => {
  it('gives Tier 1 nothing to change', async () => {
    signInAs(T1);
    mockApi([...BUILTINS, CUSTOM_RULE]);
    renderPage(`/rules?rule=${CUSTOM_RULE.id}`);
    expect(await screen.findByText(/Raise a medium alert/)).toBeInTheDocument();
    expect(await screen.findByText('SSH password guessing')).toBeInTheDocument();
    for (const name of ['New rule', 'Edit', 'Turn off', 'Archive']) {
      expect(screen.queryByRole('button', { name, hidden: true })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('switch', { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByText(/Tier 2 analysts and administrators can change/)).toBeInTheDocument();
  });

  it('does not open the form for Tier 1 from a link', async () => {
    signInAs(T1);
    mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    expect(await screen.findByText('SSH password guessing')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it("lets Tier 2 only turn an administrator's audit rule on and off, and says why", async () => {
    mockApi([...BUILTINS, CUSTOM_AUDIT_RULE]);
    const page = renderPage(`/rules?rule=${CUSTOM_AUDIT_RULE.id}`);
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(button('Archive')).toBeDisabled();
    expect(button('Turn off')).toBeEnabled();
    expect(screen.getByText(/need permission to view it/)).toBeInTheDocument();
    page.unmount();

    signInAs(ADMIN);
    renderPage(`/rules?rule=${CUSTOM_AUDIT_RULE.id}`);
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeEnabled();
    expect(button('Archive')).toBeEnabled();
  });

  it('offers the audit source only with audit.view', async () => {
    mockApi(BUILTINS);
    const page = renderPage('/rules?rule=new');
    const option = () => screen.findByRole('option', { name: "SIEMple's audit log" });
    expect(await option()).toBeDisabled();
    page.unmount();
    signInAs(ADMIN);
    renderPage('/rules?rule=new');
    expect(await option()).toBeEnabled();
  });
});

describe('turning rules on and off', () => {
  it('turns on at once, with the version on screen', async () => {
    const state = mockApi(BUILTINS);
    renderPage();
    const toggle = await screen.findByRole('switch', { name: 'Windows password guessing is on' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(state.writes).toEqual([
      { method: 'POST', path: `/api/rules/${WINDOWS_RULE.id}/enable`, body: { version: 0 } },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks before turning off, and Cancel sends nothing', async () => {
    const state = mockApi(BUILTINS);
    renderPage();
    const toggle = await screen.findByRole('switch', { name: 'SSH password guessing is on' });
    await user.click(toggle);
    const dialog = screen.getByRole('dialog', { name: 'Turn off SSH password guessing?' });
    expect(dialog).toHaveTextContent("won't raise an alert by themselves");
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await click('Cancel');
    expect(state.writes).toEqual([]);
    expect(toggle).toBeChecked();

    await user.click(toggle);
    await click('Turn off');
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(state.writes).toHaveLength(1);
  });

  it('changes nothing on a 409, and shows the other change', async () => {
    const state = mockApi(BUILTINS);
    renderPage();
    const toggle = await screen.findByRole('switch', { name: 'Windows password guessing is on' });
    state.rules = state.rules.map((r) =>
      r.id === WINDOWS_RULE.id ? { ...r, version: 1, thresholdCount: 42 } : r,
    );
    await user.click(toggle);
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed this rule');
    expect(await screen.findByText('42 in 10 min, by source IP')).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
  });
});

describe('archiving', () => {
  it('says it is permanent, asks first, and then shows the archived rule', async () => {
    const state = mockApi([...BUILTINS, CUSTOM_RULE]);
    renderPage(`/rules?rule=${CUSTOM_RULE.id}`);
    await click('Archive');
    const dialog = screen.getByRole('dialog', { name: 'Archive Sudo to root?' });
    expect(dialog).toHaveTextContent("This can't be undone.");
    await user.keyboard('{Escape}');
    expect(state.writes).toEqual([]);
    expect(screen.getByRole('dialog', { name: 'Detection rule' })).toBeInTheDocument();

    await click('Archive');
    await click('Archive permanently');
    expect(await screen.findByText(/Archived on/)).toBeInTheDocument();
    expect(state.writes).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByText('4 of 100 rules')).toBeInTheDocument();
  });

  it('is not offered for a built-in rule', async () => {
    mockApi(BUILTINS);
    renderPage(`/rules?rule=${SSH_RULE.id}`);
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });
});

describe('creating a rule', () => {
  it('sends what was entered, off by default, and opens the new rule', async () => {
    const state = mockApi(BUILTINS);
    renderPage();
    await click('New rule');
    await user.type(await screen.findByLabelText(/^Name/), 'Many sudo failures');
    await user.selectOptions(screen.getByLabelText('Condition 1 test'), 'in');
    // The last value is only typed, never made a chip. It counts too.
    await user.type(screen.getByLabelText('Condition 1 values'), '5402, 5403{Enter}5404');
    await retype(/^Matches/, '4');
    await user.type(screen.getByLabelText('Add a MITRE technique'), 'T1548.003{Enter}');
    expect(screen.getByText('T1548.003 Sudo and Sudo Caching')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'This rule in words' })).toHaveTextContent(
      'Raise a medium alert when 4 events whose Wazuh rule is 5402, 5403 or 5404 come from the ' +
        'same source IP within 10 minutes.',
    );
    await click('Create rule');
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(state.writes).toEqual([
      {
        method: 'POST',
        path: '/api/rules',
        body: {
          name: 'Many sudo failures',
          description: null,
          type: 'threshold',
          source: 'events',
          conditions: [{ field: 'rule_id', op: 'in', value: ['5402', '5403', '5404'] }],
          groupBy: 'src_ip',
          thresholdCount: 4,
          windowMinutes: 10,
          severity: 'medium',
          mitreIds: ['T1548.003'],
          enabled: false,
        },
      },
    ]);
  });

  it('warns that technique ids match exactly, without waiting for a mistake', async () => {
    mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    const field = await screen.findByLabelText('Condition 1 field');
    expect(screen.queryByText(/T1110 doesn't match T1110.001/)).not.toBeInTheDocument();
    await user.selectOptions(field, 'mitre_ids');
    expect(screen.getByText(/T1110 doesn't match T1110.001/)).toBeInTheDocument();
  });

  it('suggests techniques by ID or name', async () => {
    mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    const input = await screen.findByLabelText('Add a MITRE technique');
    const suggested = () =>
      [...(input as HTMLInputElement).list!.options].map((option) => option.value);
    expect(suggested()).toEqual([]);
    await user.type(input, 'password guess');
    expect(suggested()).toEqual(['T1110.001']);
    await retype('Add a MITRE technique', 'T1110');
    expect(suggested()).toEqual(['T1110', 'T1110.001', 'T1110.002', 'T1110.003', 'T1110.004']);
  });

  it('hides count and window for every match, and follows the source', async () => {
    signInAs(ADMIN);
    mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    await user.selectOptions(await screen.findByLabelText(/^Raise an alert on/), 'match');
    expect(screen.queryByLabelText(/^Matches/)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/^Source/), 'audit');
    await user.selectOptions(screen.getByLabelText('Condition 1 value'), 'access.denied');
    expect(screen.getByRole('region', { name: 'This rule in words' })).toHaveTextContent(
      'for every audit log entry whose action is Access denied, grouped by IP address',
    );
  });

  it('marks missing fields without asking the server', async () => {
    const state = mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    await user.type(await screen.findByLabelText(/^Description/), 'x');
    await click('Create rule');
    expect(screen.getByRole('alert')).toHaveTextContent('Check the marked fields.');
    expect(screen.getByText('Enter a name')).toBeInTheDocument();
    expect(screen.getByText('Enter a value')).toBeInTheDocument();
    expect(screen.getByText('Choose at least one MITRE technique')).toBeInTheDocument();
    expect(state.writes).toEqual([]);
  });

  it.each([
    ['RULE_NAME_TAKEN', 'Another rule already has this name'],
    ['RULE_LIMIT', 'There are already 100 rules. Archive one before adding another'],
  ])('shows %s and keeps what was typed', async (code, message) => {
    const state = mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    await user.type(await screen.findByLabelText(/^Name/), 'Mine');
    await user.type(screen.getByLabelText('Condition 1 value'), '5402');
    await user.type(screen.getByLabelText('Add a MITRE technique'), 'T1078{Enter}');
    state.next = fail(409, code, message);
    await click('Create rule');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Mine');
  });

  it("puts the server's error on the right condition", async () => {
    const state = mockApi(BUILTINS);
    renderPage('/rules?rule=new');
    await user.type(await screen.findByLabelText(/^Name/), 'Mine');
    await user.type(screen.getByLabelText('Condition 1 value'), '5402');
    await click('Add a condition');
    await user.type(screen.getByLabelText('Condition 2 value'), 'abc');
    await user.type(screen.getByLabelText('Add a MITRE technique'), 'T1078{Enter}');
    state.next = fail(400, 'VALIDATION_ERROR', 'Invalid', [
      { field: 'conditions.1.value', message: 'This value has the wrong form' },
    ]);
    await click('Create rule');
    const error = await screen.findByText('This value has the wrong form');
    expect(within(error.closest('li')!).getByLabelText('Condition 2 value')).toHaveValue('abc');
  });

  it('is off at 100 rules, with the reason', async () => {
    const rules = Array.from({ length: 100 }, (_, i) => ({
      ...CUSTOM_RULE,
      id: `7a000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      name: `Rule ${i}`,
    }));
    mockApi(rules);
    renderPage();
    expect(
      await screen.findByText('100 of 100 rules. Archive one to add another.'),
    ).toBeInTheDocument();
    expect(button('New rule')).toBeDisabled();
  });

  it('says when there are only built-in rules', async () => {
    mockApi(BUILTINS);
    renderPage();
    expect(await screen.findByText(/No rules of your own yet/)).toBeInTheDocument();
  });
});

describe('creating a rule from a hunt', () => {
  const CONDITIONS = [
    { field: 'rule_groups', op: 'contains', value: 'syscheck' },
    { field: 'mitre_ids', op: 'contains', value: 'T1565.001' },
  ] as const;

  it('fills in the form, and saves exactly the conditions of the hunt', async () => {
    const state = mockApi(BUILTINS);
    renderPage(newRulePath(CONDITIONS));
    await user.type(await screen.findByLabelText(/^Name/), 'Files changed');
    expect(screen.getByRole('region', { name: 'This rule in words' })).toHaveTextContent(
      'grouped by agent',
    );
    expect(screen.queryByText(/can match more than the hunt did/)).not.toBeInTheDocument();
    await click('Create rule');
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(state.writes[0]?.body).toEqual({
      name: 'Files changed',
      description: null,
      type: 'match',
      source: 'events',
      conditions: CONDITIONS,
      groupBy: 'agent_id',
      thresholdCount: null,
      windowMinutes: null,
      severity: 'medium',
      mitreIds: ['T1565.001'],
      enabled: false,
    });
    await waitFor(() =>
      expect(screen.getByTestId('address')).toHaveTextContent(`?rule=${CUSTOM_RULE.id}`),
    );
  });

  it("warns that a rule can't search the text of the hunt", async () => {
    mockApi(BUILTINS);
    renderPage(newRulePath(CONDITIONS, '<b>root</b>'));
    expect(await screen.findByText(/also searched for the text “<b>root<\/b>”/)).toBeVisible();
  });

  it('warns when a condition of the link was left out', async () => {
    mockApi(BUILTINS);
    renderPage(newRulePath([CONDITIONS[0], { field: 'gone', op: 'equals', value: 'x' }]));
    expect(await screen.findByText(/Part of this link wasn't valid/)).toBeVisible();
    expect(screen.queryByLabelText('Condition 2 value')).not.toBeInTheDocument();
  });

  it('leaves nothing of the hunt behind for the next new rule', async () => {
    mockApi(BUILTINS);
    renderPage(newRulePath(CONDITIONS, 'root'));
    await screen.findByLabelText(/^Name/);
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('address')).toBeEmptyDOMElement();
    await click('New rule');
    expect(await screen.findByLabelText('Condition 1 value')).toHaveValue('');
    expect(screen.getByLabelText(/^Matches/)).toHaveValue('5');
    expect(screen.queryByText(/also searched for/)).not.toBeInTheDocument();
  });

  it('shows Tier 1 the rules, and no form', async () => {
    signInAs(T1);
    mockApi(BUILTINS);
    renderPage(newRulePath(CONDITIONS));
    expect(await screen.findByText('SSH password guessing')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('editing a rule', () => {
  it('locks what a built-in rule looks for, and says why', async () => {
    const state = mockApi(BUILTINS);
    await openForm(SSH_RULE);
    const locked = screen.getByRole('region', { name: 'Locked fields' });
    expect(locked).toHaveTextContent('SIEMple maintains what this rule looks for');
    for (const text of ['SSH password guessing', 'source IP', '5710', 'T1110 Brute Force']) {
      expect(locked).toHaveTextContent(text);
    }
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Condition/)).not.toBeInTheDocument();
    expect(button('Save')).toBeDisabled();
    await retype(/^Matches/, '8');
    await click('Save');
    // The form shows the same sentence, so finding it doesn't mean the rule was saved.
    await waitFor(() => expect(state.writes).toHaveLength(1));
    expect(await screen.findByText(/when 8 events/)).toBeInTheDocument();
    expect(state.writes[0]?.body).toMatchObject({
      thresholdCount: 8,
      version: 0,
      name: SSH_RULE.name,
      conditions: SSH_RULE.conditions,
    });
  });

  it('leaves only the severity of a built-in match rule', async () => {
    mockApi(BUILTINS);
    await openForm(ACCOUNT_RULE);
    expect(screen.getByLabelText('Severity')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Matches/)).not.toBeInTheDocument();
  });

  it('lets Tier 2 tune the built-in audit rule', async () => {
    mockApi(BUILTINS);
    await openForm(LOGIN_RULE);
    expect(screen.getByLabelText(/^Matches/)).toHaveValue('5');
  });

  it('fixes the type, source and grouping of a custom rule', async () => {
    mockApi([CUSTOM_RULE]);
    await openForm(CUSTOM_RULE);
    const locked = screen.getByRole('region', { name: 'Locked fields' });
    expect(locked).toHaveTextContent('archive this rule and create a new one');
    expect(locked).toHaveTextContent('source user');
    expect(screen.queryByLabelText(/^Source/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Sudo to root');
  });

  it("keeps typed text on a 409, lists the other person's changes, and loads theirs", async () => {
    const state = mockApi([CUSTOM_RULE]);
    await openForm(CUSTOM_RULE);
    await retype(/^Name/, 'My name');
    state.rules = [{ ...CUSTOM_RULE, version: 3, thresholdCount: 9 }];
    await click('Save');
    const conflict = await screen.findByRole('alert');
    expect(conflict).toHaveFocus();
    expect(conflict).toHaveTextContent('boss changed this rule while you had it open');
    expect(conflict).toHaveTextContent('Matches: 3 → 9');
    expect(conflict).not.toHaveTextContent('Name:');
    expect(screen.getByLabelText(/^Name/)).toHaveValue('My name');
    expect(button('Save')).toBeDisabled();

    await click('Load their version and discard mine');
    await waitFor(() => expect(screen.getByLabelText(/^Matches/)).toHaveValue('9'));
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Sudo to root');
    await retype(/^Name/, 'My name');
    await click('Save');
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(state.rules[0]).toMatchObject({ name: 'My name', thresholdCount: 9, version: 4 });
  });

  it('says so when the rule was changed and changed back', async () => {
    const state = mockApi([CUSTOM_RULE]);
    await openForm(CUSTOM_RULE);
    await retype(/^Name/, 'My name');
    // Turned off and on again: two versions later, with the same settings.
    state.rules = [{ ...CUSTOM_RULE, version: 4 }];
    await click('Save');
    const conflict = await screen.findByRole('alert');
    expect(conflict).toHaveTextContent('was changed and changed back while you had it open');
    expect(conflict).toHaveTextContent('its settings are the same as before');
    expect(conflict).not.toHaveTextContent('They changed');
    expect(within(conflict).queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue('My name');

    await click('Load the current version and discard mine');
    await waitFor(() => expect(screen.getByLabelText(/^Name/)).toHaveValue('Sudo to root'));
    await retype(/^Name/, 'My name');
    await click('Save');
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(state.rules[0]).toMatchObject({ name: 'My name', version: 5 });
  });

  it('stops when the rule was archived meanwhile', async () => {
    const state = mockApi([CUSTOM_RULE]);
    await openForm(CUSTOM_RULE);
    await retype(/^Name/, 'My name');
    state.rules = [{ ...CUSTOM_RULE, version: 3, archivedAt: '2026-12-26T14:00:00.000Z' }];
    await click('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent('can no longer be changed');
    expect(screen.getByLabelText(/^Name/)).toHaveValue('My name');
    await click('Discard mine and show the rule');
    expect(await screen.findByText(/Archived on/)).toBeInTheDocument();
  });

  it('asks before closing with unsaved changes, by Escape or Cancel', async () => {
    mockApi([CUSTOM_RULE]);
    await openForm(CUSTOM_RULE);
    await retype(/^Name/, 'My name');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
    expect(screen.getByLabelText(/^Name/)).toHaveValue('My name');

    await click('Cancel');
    await click('Discard changes');
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
  });

  it('closes without asking when nothing changed', async () => {
    mockApi([CUSTOM_RULE]);
    await openForm(CUSTOM_RULE);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
