import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import {
  FIND_CHAT_BUTTON,
  FIND_CHAT_BUTTON_BUSY,
  FIND_CHAT_EMPTY,
  FIND_CHAT_FAILED,
  FIND_CHAT_HINT,
  FIND_CHAT_RESULTS_LABEL,
  TELEGRAM_CHAT_TYPE_LABELS,
  USE_CHAT_BUTTON,
} from '../constants/chatFinder.ts';
import { DeliveryErrorText } from './DeliveryErrorText.tsx';
import type { ITelegramChatLookup } from '../types/alertSettings.types.ts';

interface ITelegramChatFinderProps {
  // The token typed in the form, if any. It wins over the saved one.
  typedToken: string | null;
  hasSavedToken: boolean;
  onUse: (chatId: string) => void;
}

// Lists the chats the bot has seen, so nobody has to read the chat id out of Telegram's JSON.
export const TelegramChatFinder: React.FC<ITelegramChatFinderProps> = ({
  typedToken,
  hasSavedToken,
  onUse,
}) => {
  const [busy, setBusy] = useState(false);
  const [lookup, setLookup] = useState<ITelegramChatLookup | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const find = async () => {
    setBusy(true);
    setFailure(null);
    setLookup(null);
    try {
      setLookup(await alertSettingsService.telegramChats(typedToken ?? undefined));
    } catch (err) {
      setFailure(apiErrorMessage(err, FIND_CHAT_FAILED));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          icon={<Search className="size-3.5" />}
          disabled={busy || (!typedToken && !hasSavedToken)}
          onClick={() => void find()}
        >
          {busy ? FIND_CHAT_BUTTON_BUSY : FIND_CHAT_BUTTON}
        </Button>
        <span className="text-xs text-subtle">{FIND_CHAT_HINT}</span>
      </div>

      {failure && (
        <p role="alert" className="text-xs text-high">
          {failure}
        </p>
      )}
      {lookup?.error && (
        <div role="alert">
          <DeliveryErrorText error={lookup.error} explanation={lookup.explanation} />
        </div>
      )}
      {lookup && !lookup.error && lookup.chats.length === 0 && (
        <p className="text-xs text-muted">{FIND_CHAT_EMPTY}</p>
      )}
      {lookup && lookup.chats.length > 0 && (
        <ul
          aria-label={FIND_CHAT_RESULTS_LABEL}
          className="divide-y divide-line rounded border border-line"
        >
          {lookup.chats.map((chat) => (
            <li
              key={chat.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-ink">{chat.title}</p>
                <p className="font-mono text-[11px] text-muted">
                  {TELEGRAM_CHAT_TYPE_LABELS[chat.type]} · {chat.id}
                </p>
              </div>
              <Button
                size="sm"
                aria-label={`${USE_CHAT_BUTTON} ${chat.title}`}
                onClick={() => onUse(chat.id)}
              >
                {USE_CHAT_BUTTON}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
