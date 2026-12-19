import React, { useState } from 'react';
import { Button } from '@/components/ui/Button.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import {
  BOT_NOT_CHECKED,
  CHECK_TOKEN_BUTTON,
  CHECK_TOKEN_BUTTON_BUSY,
  CHECK_TOKEN_FAILED,
} from '../constants/chatFinder.ts';
import { DeliveryErrorText } from './DeliveryErrorText.tsx';
import type { ITelegramTokenCheck } from '../types/alertSettings.types.ts';

interface ITelegramTokenCheckProps {
  // The bot Telegram confirmed when the token was saved or last checked.
  username: string | null;
}

// For a saved token: asks Telegram whose it is. A valid token doesn't prove the chat id is right,
// so this is not a delivery test.
export const TelegramTokenCheck: React.FC<ITelegramTokenCheckProps> = ({ username }) => {
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<ITelegramTokenCheck | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const check = async () => {
    setBusy(true);
    setFailure(null);
    setChecked(null);
    try {
      setChecked(await alertSettingsService.checkTelegramToken());
    } catch (err) {
      setFailure(apiErrorMessage(err, CHECK_TOKEN_FAILED));
    } finally {
      setBusy(false);
    }
  };

  const bot = checked?.ok && checked.username ? checked.username : username;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-muted">{bot ? `Bot: @${bot}` : BOT_NOT_CHECKED}</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void check()}>
          {busy ? CHECK_TOKEN_BUTTON_BUSY : CHECK_TOKEN_BUTTON}
        </Button>
      </div>
      {failure && (
        <p role="alert" className="text-xs text-high">
          {failure}
        </p>
      )}
      {checked && !checked.ok && (
        <div role="alert">
          <DeliveryErrorText error={checked.error} explanation={checked.explanation} />
        </div>
      )}
    </div>
  );
};
