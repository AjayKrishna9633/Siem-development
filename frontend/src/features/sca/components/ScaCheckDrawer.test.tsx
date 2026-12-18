import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ScaCheckDrawer } from './ScaCheckDrawer.tsx';
import { makeCheck } from '../test-fixtures.ts';
import type { IScaCheck } from '../types/sca.types.ts';

const show = (check: IScaCheck | null, extra: { loading?: boolean; error?: string } = {}) => {
  const onClose = vi.fn();
  render(
    <ScaCheckDrawer
      check={check}
      loading={extra.loading ?? false}
      error={extra.error ?? null}
      onClose={onClose}
    />,
  );
  return { onClose };
};

const section = (name: string) => screen.getByRole('region', { name });

describe('ScaCheckDrawer', () => {
  it('shows every section of a failed check', () => {
    show(makeCheck(35520));
    const dialog = screen.getByRole('dialog', { name: 'Check' });
    expect(
      within(dialog).getByRole('heading', { name: 'Ensure setting 35520 is configured.' }),
    ).toBeVisible();
    expect(within(dialog).getByText('Check 35520')).toBeInTheDocument();
    expect(within(dialog).getByText('Failed')).toBeInTheDocument();
    expect(section('Description')).toHaveTextContent(
      'This setting controls how the service behaves.',
    );
    expect(section('Rationale')).toHaveTextContent('A weak value lets an attacker in.');
    expect(section('Remediation')).toHaveTextContent('# chmod 600 /etc/ssh/sshd_config');
    const checked = section('What it checked');
    expect(checked).toHaveTextContent('All of these rules must hold');
    expect(checked).toHaveTextContent('f:/etc/ssh/sshd_config -> r:^PermitRootLogin\\s+no');
    expect(within(checked).getByText('file', { selector: 'span' })).toBeInTheDocument();
    expect(checked).toHaveTextContent('/etc/ssh/sshd_config');
    expect(checked).toHaveTextContent('sshd -T');
  });

  it('keeps the line breaks of the remediation, as preformatted text', () => {
    show(makeCheck(1));
    const pre = section('Remediation').querySelector('pre');
    expect(pre).not.toBeNull();
    expect(pre?.textContent).toBe('Run the following command:\n# chmod 600 /etc/ssh/sshd_config');
  });

  it('groups compliance tags by framework, with its name and each tag', () => {
    show(makeCheck(1));
    const compliance = section('Compliance');
    const cis = within(compliance).getByText('CIS').closest('div') as HTMLElement;
    expect(within(cis).getByText('5.1.1')).toBeInTheDocument();
    expect(within(cis).getByText('5.1.2')).toBeInTheDocument();
    const mitre = within(compliance).getByText('MITRE techniques').closest('div') as HTMLElement;
    expect(within(mitre).getAllByText(/^T10/)).toHaveLength(2);
    expect(within(mitre).queryByText('5.1.1')).not.toBeInTheDocument();
  });

  it('says why a check was not applicable, and only then', () => {
    const { unmount } = render(
      <ScaCheckDrawer
        check={makeCheck(2, { result: 'not_applicable', reason: "Could not open dir '/etc/x'" })}
        loading={false}
        error={null}
        onClose={() => undefined}
      />,
    );
    expect(section('Why N/A')).toHaveTextContent("Could not open dir '/etc/x'");
    expect(screen.getByText('N/A')).toBeInTheDocument();
    unmount();
    show(makeCheck(3, { result: 'passed', reason: 'ignored' }));
    expect(screen.queryByRole('region', { name: 'Why N/A' })).not.toBeInTheDocument();
  });

  it('hides sections the check has nothing for', () => {
    show(
      makeCheck(4, {
        description: null,
        rationale: null,
        remediation: null,
        condition: null,
        compliance: [],
        rules: [],
        targets: {},
      }),
    );
    for (const name of [
      'Description',
      'Rationale',
      'Remediation',
      'What it checked',
      'Compliance',
      'Why N/A',
    ]) {
      expect(screen.queryByRole('region', { name }), name).not.toBeInTheDocument();
    }
  });

  it('lists a Windows registry target', () => {
    show(
      makeCheck(5, {
        targets: { registry: 'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Lsa' },
        rules: [{ type: 'registry', rule: 'r:HKLM\\SYSTEM -> RestrictAnonymous -> 1' }],
      }),
    );
    expect(section('What it checked')).toHaveTextContent('Registry');
    expect(section('What it checked')).toHaveTextContent('Control\\Lsa');
  });

  it('closes with Escape and keeps focus inside', async () => {
    const user = userEvent.setup();
    const { onClose } = show(makeCheck(6));
    await user.tab();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows loading and error states without a check', () => {
    const { unmount } = render(
      <ScaCheckDrawer check={null} loading error={null} onClose={() => undefined} />,
    );
    expect(screen.getByText('Loading check…')).toBeInTheDocument();
    unmount();
    const again = render(
      <ScaCheckDrawer
        check={null}
        loading={false}
        error="Wazuh is down"
        onClose={() => undefined}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Wazuh is down');
    again.unmount();
    render(<ScaCheckDrawer check={null} loading={false} error={null} onClose={() => undefined} />);
    expect(screen.getByText('This check could not be found.')).toBeInTheDocument();
  });
});
