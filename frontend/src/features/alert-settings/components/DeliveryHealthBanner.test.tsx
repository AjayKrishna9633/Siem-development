import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server.ts';
import { DeliveryHealthBanner } from './DeliveryHealthBanner.tsx';
import type { IAlertChannelDelivery } from '../types/alertSettings.types.ts';

const channel = (patch: Partial<IAlertChannelDelivery>): IAlertChannelDelivery => ({
  channel: 'telegram',
  health: 'working',
  sent: 1,
  failed: 0,
  retrying: 0,
  held: 0,
  lastSentAt: null,
  lastFailedAt: null,
  lastError: null,
  explanation: null,
  lastTest: null,
  resendable: { willSend: 0, open: 0, closed: 0 },
  ...patch,
});

const respond = (channels: IAlertChannelDelivery[]) =>
  server.use(
    http.get('*/api/settings/alerts/delivery', () =>
      HttpResponse.json({
        statusCode: 200,
        message: 'ok',
        data: { windowHours: 24, channels, failures: [] },
      }),
    ),
  );

const renderBanner = () =>
  render(
    <MemoryRouter>
      <DeliveryHealthBanner />
    </MemoryRouter>,
  );

describe('DeliveryHealthBanner', () => {
  it('warns and links to the settings when a channel is failing', async () => {
    respond([channel({ health: 'failing' }), channel({ channel: 'email', health: 'off' })]);
    renderBanner();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Telegram alert notifications are not being delivered. Send a test notification once it is fixed.',
    );
    expect(screen.getByRole('link', { name: 'Open alert settings' })).toHaveAttribute(
      'href',
      '/settings/alerts',
    );
  });

  it('names every failing channel', async () => {
    respond([channel({ channel: 'email', health: 'failing' }), channel({ health: 'failing' })]);
    renderBanner();
    expect(await screen.findByRole('alert')).toHaveTextContent('Email and Telegram');
  });

  it('shows nothing when channels work, recovered or are off', async () => {
    respond([channel({ health: 'degraded' }), channel({ channel: 'email', health: 'off' })]);
    renderBanner();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows nothing when the status cannot be read', async () => {
    server.use(
      http.get('*/api/settings/alerts/delivery', () =>
        HttpResponse.json({ statusCode: 500, message: 'down' }, { status: 500 }),
      ),
    );
    renderBanner();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
