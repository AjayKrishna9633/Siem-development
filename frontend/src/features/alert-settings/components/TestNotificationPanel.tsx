import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import { DeliveryErrorText } from './DeliveryErrorText.tsx';
import { CHANNEL_LABELS } from '../constants/delivery.ts';
import type { IChannelTestResult } from '../types/alertSettings.types.ts';

// Sends to the saved settings, so save first.
export const TestNotificationPanel: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<IChannelTestResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    setResults(null);
    try {
      setResults(await alertSettingsService.test());
    } catch (err) {
      setError(apiErrorMessage(err, 'The test notification could not be sent.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Sends a test message to every channel that is turned on in the saved settings.
        </p>
        <Button icon={<Send className="size-3.5" />} disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending...' : 'Send test notification'}
        </Button>
      </div>
      {results && (
        <ul className="space-y-2" aria-label="Test results">
          {results.map((r) => (
            <li key={r.channel} className="flex flex-wrap items-center gap-2 text-sm">
              <StatusBadge tone={r.ok ? 'success' : 'danger'} dot>
                {CHANNEL_LABELS[r.channel]}: {r.ok ? 'sent' : 'failed'}
              </StatusBadge>
              {!r.ok && <DeliveryErrorText error={r.error} explanation={r.explanation} />}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-high">
          {error}
        </p>
      )}
    </div>
  );
};
