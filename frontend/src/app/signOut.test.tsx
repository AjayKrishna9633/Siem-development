import { afterEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  render(
    <MemoryRouter initialEntries={[url]}>
      <AppRoutes />
    </MemoryRouter>,
  );
};

// The next person to sign in must not land on the last one's filters.
it('starts afresh after signing out', async () => {
  server.use(
    http.get('*/api/events', () =>
      HttpResponse.json({ statusCode: 200, message: 'ok', data: { items: [], nextCursor: null } }),
    ),
    http.get('*/api/agents', () => HttpResponse.json({}, { status: 503 })),
    http.post('*/api/auth/logout', () => HttpResponse.json({})),
    http.post('*/api/auth/login', () =>
      HttpResponse.json({
        statusCode: 200,
        message: 'ok',
        data: {
          accessToken: 'token',
          user: {
            id: 'other',
            email: 'other@example.com',
            username: 'other',
            role: 't1_analyst',
            permissions: ['alerts.view'],
          },
        },
      }),
    ),
  );
  openAs(['alerts.view'], '/events?q=secret-host');
  expect(await screen.findByLabelText('Search events')).toHaveValue('secret-host');
  await userEvent.click(screen.getByRole('button', { expanded: false }));
  await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
  await userEvent.type(await screen.findByLabelText('Email'), 'other@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await userEvent.click(screen.getByRole('button', { name: 'Login' }));
  await screen.findByRole('navigation', { name: 'Main' });
  expect(screen.queryByDisplayValue('secret-host')).not.toBeInTheDocument();
  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, signedOut: false });
});
