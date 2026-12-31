import { afterEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useAuthStore, type Permission } from '@/features/auth';
import { SideNav } from './SideNav.tsx';

afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

const renderAs = (permissions: Permission[]) => {
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't1_analyst', permissions },
    isAuthenticated: true,
  });
  render(
    <MemoryRouter>
      <SideNav />
    </MemoryRouter>,
  );
};

it('links to the MITRE matrix for people who may see alerts', () => {
  renderAs(['alerts.view']);
  expect(screen.getByRole('link', { name: 'MITRE ATT&CK' })).toHaveAttribute('href', '/mitre');
});

it('links to the dashboard only for people who may see both agents and alerts', () => {
  renderAs(['agents.view', 'alerts.view']);
  expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard');
});

it.each<Permission>(['agents.view', 'alerts.view'])('hides it with only %s', (permission) => {
  renderAs([permission]);
  expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
});

it('hides the MITRE matrix from everyone else', () => {
  renderAs(['agents.view']);
  expect(screen.queryByRole('link', { name: 'MITRE ATT&CK' })).not.toBeInTheDocument();
});

it('links to threat hunting, after the rules, for people who may see alerts', () => {
  renderAs(['alerts.view']);
  const names = screen.getAllByRole('link').map((l) => l.getAttribute('aria-label'));
  expect(names[names.indexOf('Detection rules') + 1]).toBe('Threat hunting');
  expect(screen.getByRole('link', { name: 'Threat hunting' })).toHaveAttribute('href', '/hunt');
});

it('links to malware, after file integrity, for people who may see alerts', () => {
  renderAs(['alerts.view']);
  const names = screen.getAllByRole('link').map((l) => l.getAttribute('aria-label'));
  expect(names[names.indexOf('File integrity') + 1]).toBe('Malware');
  expect(screen.getByRole('link', { name: 'Malware' })).toHaveAttribute('href', '/malware');
});
