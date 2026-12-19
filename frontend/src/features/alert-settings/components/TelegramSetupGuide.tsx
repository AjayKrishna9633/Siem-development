import React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  TELEGRAM_CHAT_ID_KINDS,
  TELEGRAM_GUIDE_SCOPE_NOTE,
  TELEGRAM_GUIDE_STEPS,
  TELEGRAM_GUIDE_TITLE,
  TELEGRAM_GUIDE_TOKEN_WARNING,
  TELEGRAM_GUIDE_UPGRADE_NOTE,
} from '../constants/telegramGuide.ts';

// Where people get stuck is the chat id, so the guide sits next to the field.
export const TelegramSetupGuide: React.FC = () => (
  <details className="group rounded border border-line bg-raised/30">
    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent">
      <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90" />
      {TELEGRAM_GUIDE_TITLE}
    </summary>
    <div className="space-y-4 border-t border-line px-4 py-3 text-sm text-muted">
      <ol className="list-decimal space-y-2 pl-5">
        {TELEGRAM_GUIDE_STEPS.map((step) => (
          <li key={step.title}>
            <span className="text-ink">{step.title}.</span> {step.body}
          </li>
        ))}
      </ol>
      <p className="text-xs text-high">{TELEGRAM_GUIDE_TOKEN_WARNING}</p>
      <div>
        <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.5px] text-muted">
          What a chat id looks like
        </p>
        <ul aria-label="Chat id formats" className="space-y-1">
          {TELEGRAM_CHAT_ID_KINDS.map((k) => (
            <li key={k.kind} className="flex flex-wrap items-baseline gap-2">
              <span>{k.kind}:</span>
              <code className="font-mono text-xs text-ink">{k.example}</code>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs">{TELEGRAM_GUIDE_UPGRADE_NOTE}</p>
      </div>
      <p className="border-t border-line pt-3 text-xs">{TELEGRAM_GUIDE_SCOPE_NOTE}</p>
    </div>
  </details>
);
