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

it('hides it from everyone else', () => {
  renderAs(['agents.view']);
  expect(screen.queryByRole('link', { name: 'MITRE ATT&CK' })).not.toBeInTheDocument();
});
