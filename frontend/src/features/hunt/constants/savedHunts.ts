import type { SavedHuntRange } from '../types/hunt.types.ts';

// As on the server (backend domain/constants/hunts.ts).
export const MAX_NAME_LENGTH = 120;

export const SAVED_RANGE_LABELS: Readonly<Record<SavedHuntRange, string>> = {
  '1h': 'Last hour',
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
