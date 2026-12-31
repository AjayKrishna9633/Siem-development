import { afterEach, beforeEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { useAuthStore } from '../store/authStore.ts';
import { Login } from './Login.tsx';
import { ProtectedRoute } from './ProtectedRoute.tsx';

const nobody = { user: null, isAuthenticated: false, isLoading: false, signedOut: false };
beforeEach(() => useAuthStore.setState(nobody));
afterEach(() => useAuthStore.setState(nobody));

const Here: React.FC = () => {
  const { pathname, search, hash } = useLocation();
  return (
    <>
      <output data-testid="here">{pathname + search + hash}</output>
    </>
  );
};

const signIn = async (url: string) => {
  server.use(
    http.post('*/api/auth/login', () =>
      HttpResponse.json({
        statusCode: 200,
        message: 'ok',
        data: {
          accessToken: 'token',
          user: {
            id: 'me',
            email: 'me@example.com',
            username: 'me',
            role: 't1_analyst',
            permissions: ['alerts.view'],
          },
        },
      }),
    ),
  );
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<ProtectedRoute />}>
          <Route path="*" element={<Here />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await userEvent.type(screen.getByLabelText('Email'), 'me@example.com');
  await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await userEvent.click(screen.getByRole('button', { name: 'Login' }));
  return (await screen.findByTestId('here')).textContent;
};

it('returns to the whole link that asked for the sign-in', async () => {
  const link = '/events?range=7d&q=disk%20100%25&severity=high#top';
  expect(await signIn(link)).toBe(link);
});

it('goes to the start page when nothing asked for it', async () => {
  expect(await signIn('/login')).toBe('/');
});
