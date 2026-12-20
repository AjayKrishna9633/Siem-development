import type { AlertChannel, AlertChannelHealth } from '../types/alertSettings.types.ts';

export const CHANNEL_LABELS: Record<AlertChannel, string> = {
  email: 'Email',
  telegram: 'Telegram',
};

export const HEALTH_LABELS: Record<AlertChannelHealth, string> = {
  off: 'Off',
  no_data: 'No data yet',
  working: 'Working',
  degraded: 'Recovered from failures',
  failing: 'Not delivering',
};

export const HEALTH_TONES: Record<
  AlertChannelHealth,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  off: 'neutral',
  no_data: 'info',
  working: 'success',
  degraded: 'warning',
  failing: 'danger',
};

export const DELIVERY_LOAD_ERROR = 'Failed to load the delivery status.';
export const SETTINGS_ALERTS_PATH = '/settings/alerts';
export const HELD_LABEL = 'Held';
export const HELD_HINT = 'Waiting to be sent together as a digest.';
export const LAST_TEST_LABEL = 'Last test';
export const BANNER_TEST_HINT = 'Send a test notification once it is fixed.';
export const NO_REASON_RECORDED = 'No reason recorded.';
export const TECHNICAL_DETAIL_LABEL = 'Technical detail';
