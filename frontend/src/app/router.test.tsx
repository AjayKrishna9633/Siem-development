import { afterEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { useAuthStore, type Permission } from '@/features/auth';
import { server } from '@/test/server.ts';
import { AppRoutes } from './router.tsx';

afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

const openAs = (permissions: Permission[], url: string) => {
  useAuthStore.setState({
    user: { id: 'me', email: 'me@example.com', username: 'me', role: 't1_analyst', permissions },
    isAuthenticated: true,
    isLoading: false,
  });
  server.use(http.get('*/api/agents/overview', () => HttpResponse.json({}, { status: 503 })));
  render(
    <MemoryRouter initialEntries={[url]}>
      <AppRoutes />
    </MemoryRouter>,
  );
};

it('opens the dashboard first for people who may see agents and alerts', async () => {
  openAs(['agents.view', 'alerts.view'], '/');
  expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});

it('opens the profile for people who may not', () => {
  openAs(['agents.view'], '/');
  expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/profile/i);
});

it.each<Permission>(['agents.view', 'alerts.view'])(
  'refuses the dashboard with only %s',
  (permission) => {
    openAs([permission], '/dashboard');
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
  },
);

it('opens the threat hunting page with alerts.view only', () => {
  openAs(['alerts.view'], '/hunt');
  expect(screen.getByRole('heading', { name: 'Threat hunting' })).toBeInTheDocument();
});

it('refuses threat hunting without it', () => {
  openAs(['agents.view'], '/hunt');
  expect(screen.queryByRole('heading', { name: 'Threat hunting' })).not.toBeInTheDocument();
});

it('opens the malware page with alerts.view only', () => {
  server.use(
    http.get('*/api/malware/findings', () => HttpResponse.json({}, { status: 503 })),
    http.get('*/api/agents', () => HttpResponse.json({}, { status: 403 })),
  );
  openAs(['alerts.view'], '/malware');
  expect(screen.getByRole('heading', { name: 'Malware' })).toBeInTheDocument();
});

it('refuses the malware page without it', () => {
  openAs(['agents.view'], '/malware');
  expect(screen.queryByRole('heading', { name: 'Malware' })).not.toBeInTheDocument();
});
