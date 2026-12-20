import React, { useCallback } from 'react';
import { Link } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import { useRemote } from '@/hooks/useRemote.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import {
  BANNER_TEST_HINT,
  CHANNEL_LABELS,
  DELIVERY_LOAD_ERROR,
  SETTINGS_ALERTS_PATH,
} from '../constants/delivery.ts';

// For administrators: says so on the Alerts page when a channel has stopped delivering.
// Stays silent while loading or if the status can't be read.
export const DeliveryHealthBanner: React.FC = () => {
  const fetchStatus = useCallback(() => alertSettingsService.delivery(), []);
  const { data } = useRemote(fetchStatus, DELIVERY_LOAD_ERROR);
  const failing = data?.channels.filter((c) => c.health === 'failing') ?? [];
  if (failing.length === 0) return null;

  const names = failing.map((c) => CHANNEL_LABELS[c.channel]).join(' and ');
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
    >
      <TriangleAlert className="size-4 shrink-0" />
      <span>
        {names} alert notifications are not being delivered. {BANNER_TEST_HINT}
      </span>
      <Link to={SETTINGS_ALERTS_PATH} className="font-medium underline">
        Open alert settings
      </Link>
    </div>
  );
};
