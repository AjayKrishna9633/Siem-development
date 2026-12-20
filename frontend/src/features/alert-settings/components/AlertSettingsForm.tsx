import React, { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button.tsx';
import { Checkbox, Field, Input, Select, Toggle } from '@/components/ui/Form.tsx';
import { PasswordInput } from '@/components/ui/PasswordInput.tsx';
import { FormSection } from '@/components/common/FormSection.tsx';
import { apiErrorMessage } from '@/lib/errors.ts';
import { levelToSeverity, type Severity } from '@/lib/severity.ts';
import { cn } from '@/lib/cn.ts';
import { alertSettingsService } from '../api/alertSettingsApi.ts';
import type {
  AlertLifecycleEvent,
  IAlertSettings,
  IAlertSettingsInput,
} from '../types/alertSettings.types.ts';
import { MAX_RECIPIENTS, parseRecipients, recipientProblem } from '../utils/recipients.ts';
import { NOTIFY_SEVERITY_OPTIONS } from '../constants/notifySeverity.ts';
import {
  DIGEST_LABEL,
  DIGEST_THRESHOLD_HINT,
  DIGEST_THRESHOLD_LABEL,
  DIGEST_THRESHOLD_MAX,
  DIGEST_THRESHOLD_MIN,
  NOTIFY_CHANNEL_FAILURES_HINT,
  NOTIFY_CHANNEL_FAILURES_LABEL,
  NOTIFY_EVENT_OPTIONS,
  NOTIFY_EVENTS_HINT,
  NOTIFY_EVENTS_LABEL,
} from '../constants/notifyEvents.ts';
import { TELEGRAM_CHAT_ID_HINT } from '../constants/telegramGuide.ts';
import { TelegramChatFinder } from './TelegramChatFinder.tsx';
import { TelegramTokenCheck } from './TelegramTokenCheck.tsx';
import { TelegramSetupGuide } from './TelegramSetupGuide.tsx';

interface IAlertSettingsFormProps {
  settings: IAlertSettings;
  onSaved: (settings: IAlertSettings) => void;
  onReload: () => void;
}

type TokenMode = 'keep' | 'replace' | 'remove';

const areaClass = cn(
  'w-full rounded border border-line-strong bg-canvas px-3 py-2 font-mono text-xs text-ink placeholder:text-subtle',
  'focus:border-accent/70 focus:outline-none focus:ring-1 focus:ring-accent/40',
);

const isStale = (err: unknown) =>
  axios.isAxiosError<{ code?: string }>(err) &&
  err.response?.data?.code === 'ALERT_SETTINGS_CHANGED_ELSEWHERE';

const numberOrNaN = (value: string) => (value.trim() === '' ? Number.NaN : Number(value));

export const AlertSettingsForm: React.FC<IAlertSettingsFormProps> = ({
  settings,
  onSaved,
  onReload,
}) => {
  const [minLevel, setMinLevel] = useState(String(settings.minLevel));
  const [windowMinutes, setWindowMinutes] = useState(String(settings.groupWindowMinutes));
  const [cooldown, setCooldown] = useState(String(settings.notifyCooldownMinutes));
  const [notifyFrom, setNotifyFrom] = useState<Severity>(settings.notifyMinSeverity);
  const [notifyEvents, setNotifyEvents] = useState<AlertLifecycleEvent[]>(settings.notifyEvents);
  const [notifyChannelFailures, setNotifyChannelFailures] = useState(
    settings.notifyChannelFailures,
  );
  const [notifyDigest, setNotifyDigest] = useState(settings.notifyDigest);
  const [digestThreshold, setDigestThreshold] = useState(String(settings.digestThreshold));
  const [emailEnabled, setEmailEnabled] = useState(settings.emailEnabled);
  const [recipients, setRecipients] = useState(settings.emailRecipients.join('\n'));
  const [telegramEnabled, setTelegramEnabled] = useState(settings.telegramEnabled);
  const [chatId, setChatId] = useState(settings.telegramChatId ?? '');
  // Never prefilled: a stored token shows as "saved" until it's replaced or removed.
  const [tokenMode, setTokenMode] = useState<TokenMode>(
    settings.telegramTokenSet ? 'keep' : 'replace',
  );
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; stale: boolean } | null>(null);

  const parsedRecipients = parseRecipients(recipients);
  const recipientsError = recipientProblem(parsedRecipients);
  const level = Number(minLevel);
  const levelSeverity =
    Number.isInteger(level) && level >= 3 && level <= 16 ? levelToSeverity(level) : null;
  const tokenWillBeSet =
    tokenMode === 'keep'
      ? settings.telegramTokenSet
      : tokenMode === 'replace' && token.trim() !== '';
  const keyMissing =
    !settings.encryptionAvailable && tokenMode === 'replace' && token.trim() !== '';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const input: IAlertSettingsInput = {
      minLevel: numberOrNaN(minLevel),
      groupWindowMinutes: numberOrNaN(windowMinutes),
      notifyCooldownMinutes: numberOrNaN(cooldown),
      notifyMinSeverity: notifyFrom,
      notifyEvents,
      notifyChannelFailures,
      notifyDigest,
      digestThreshold: numberOrNaN(digestThreshold),
      emailEnabled,
      emailRecipients: parsedRecipients,
      telegramEnabled,
      telegramChatId: chatId.trim() || null,
      version: settings.version,
      ...(tokenMode === 'replace' && token.trim() && { telegramToken: token.trim() }),
      ...(tokenMode === 'remove' && { telegramToken: '' }),
    };
    try {
      const saved = await alertSettingsService.save(input);
      setToken('');
      setTokenMode(saved.telegramTokenSet ? 'keep' : 'replace');
      toast.success('Alert settings saved.');
      onSaved(saved);
    } catch (err: unknown) {
      setError({
        message: apiErrorMessage(err, 'The alert settings could not be saved.'),
        stale: isStale(err),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-8">
      <FormSection title="What becomes an alert">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Minimum Wazuh level"
            required
            hint={
              levelSeverity
                ? `Level ${level} and above: ${levelSeverity} severity and up. Applies to new events.`
                : 'Between 3 and 16.'
            }
          >
            <Input
              type="number"
              min={3}
              max={16}
              value={minLevel}
              onChange={(e) => setMinLevel(e.target.value)}
              required
            />
          </Field>
          <Field
            label="Grouping window (minutes)"
            required
            hint="Repeats of a rule on an agent within this gap join the open alert."
          >
            <Input
              type="number"
              min={1}
              max={1440}
              value={windowMinutes}
              onChange={(e) => setWindowMinutes(e.target.value)}
              required
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Notifications">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Notify from"
            hint="New alerts at this severity and above are announced on the channels below."
          >
            <Select
              aria-label="Notify from"
              value={notifyFrom}
              onChange={(e) => setNotifyFrom(e.target.value as Severity)}
            >
              {NOTIFY_SEVERITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Notification cooldown (minutes)"
            required
            hint="After a notification, the same rule on the same agent isn't announced again for this long. 0 turns it off."
          >
            <Input
              type="number"
              min={0}
              max={1440}
              value={cooldown}
              onChange={(e) => setCooldown(e.target.value)}
              required
            />
          </Field>
        </div>
        <div className="space-y-3">
          <Toggle
            checked={notifyDigest}
            onChange={setNotifyDigest}
            label={<span className="text-sm text-ink">{DIGEST_LABEL}</span>}
          />
          {notifyDigest && (
            <div className="max-w-xs">
              <Field label={DIGEST_THRESHOLD_LABEL} required hint={DIGEST_THRESHOLD_HINT}>
                <Input
                  type="number"
                  min={DIGEST_THRESHOLD_MIN}
                  max={DIGEST_THRESHOLD_MAX}
                  value={digestThreshold}
                  onChange={(e) => setDigestThreshold(e.target.value)}
                  required
                />
              </Field>
            </div>
          )}
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm text-ink">{NOTIFY_EVENTS_LABEL}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {NOTIFY_EVENT_OPTIONS.map((o) => (
              <Checkbox
                key={o.value}
                checked={notifyEvents.includes(o.value)}
                onChange={(on) =>
                  setNotifyEvents((current) =>
                    on ? [...current, o.value] : current.filter((e) => e !== o.value),
                  )
                }
                label={o.label}
              />
            ))}
          </div>
          <p className="text-xs text-subtle">{NOTIFY_EVENTS_HINT}</p>
        </fieldset>
        <div className="space-y-1">
          <Toggle
            checked={notifyChannelFailures}
            onChange={setNotifyChannelFailures}
            label={<span className="text-sm text-ink">{NOTIFY_CHANNEL_FAILURES_LABEL}</span>}
          />
          <p className="text-xs text-subtle">{NOTIFY_CHANNEL_FAILURES_HINT}</p>
        </div>
      </FormSection>

      <FormSection title="Email">
        <Toggle
          checked={emailEnabled}
          onChange={setEmailEnabled}
          label={<span className="text-sm text-ink">Email new alerts</span>}
        />
        {emailEnabled && !settings.emailConfigured && (
          <p className="text-xs text-high">
            Email isn&apos;t set up yet, so nothing can be sent. Set it up under Settings → Email.
          </p>
        )}
        <Field
          label="Recipients"
          hint={`One address per line, up to ${MAX_RECIPIENTS}.`}
          error={recipientsError ?? undefined}
        >
          <textarea
            aria-label="Recipients"
            rows={3}
            value={recipients}
            onChange={(e) => setRecipients(e.target.value)}
            placeholder="soc@example.com"
            spellCheck={false}
            className={areaClass}
          />
        </Field>
      </FormSection>

      <FormSection title="Telegram">
        <Toggle
          checked={telegramEnabled}
          onChange={setTelegramEnabled}
          label={<span className="text-sm text-ink">Send new alerts to Telegram</span>}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-sm text-ink">Bot token</span>
            {tokenMode === 'keep' ? (
              <div className="flex gap-2">
                <Input value="" placeholder="•••• saved" disabled aria-label="Saved bot token" />
                <Button onClick={() => setTokenMode('replace')}>Replace</Button>
                <Button variant="ghost" onClick={() => setTokenMode('remove')}>
                  Remove
                </Button>
              </div>
            ) : tokenMode === 'remove' ? (
              <div className="flex items-center gap-2">
                <p className="text-sm text-muted">The token is removed when you save.</p>
                <Button variant="ghost" onClick={() => setTokenMode('keep')}>
                  Undo
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <PasswordInput
                  aria-label="Bot token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="123456789:AA..."
                />
                {settings.telegramTokenSet && (
                  <Button
                    onClick={() => {
                      setToken('');
                      setTokenMode('keep');
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            )}
            <span className="block text-xs text-subtle">
              From @BotFather. Stored encrypted and never shown again.
            </span>
            {tokenMode === 'keep' && <TelegramTokenCheck username={settings.telegramBotUsername} />}
          </div>
          <Field label="Chat id" hint={TELEGRAM_CHAT_ID_HINT}>
            <Input
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              placeholder="-1001234567890"
              spellCheck={false}
            />
          </Field>
        </div>
        <TelegramChatFinder
          typedToken={tokenMode === 'replace' && token.trim() ? token.trim() : null}
          hasSavedToken={tokenMode === 'keep' && settings.telegramTokenSet}
          onUse={setChatId}
        />
        <TelegramSetupGuide />
        {telegramEnabled && (!tokenWillBeSet || !chatId.trim()) && (
          <p className="text-xs text-high">Telegram needs both a bot token and a chat id.</p>
        )}
        {keyMissing && (
          <p className="text-xs text-high">
            SETTINGS_ENCRYPTION_KEY isn&apos;t set on the server, so a token can&apos;t be stored.
            Add it to .env and restart SIEMple.
          </p>
        )}
      </FormSection>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded border border-high/40 bg-high/10 px-3 py-2 text-sm text-high"
        >
          <span>{error.message}</span>
          {error.stale && (
            <Button size="sm" variant="outline" onClick={onReload}>
              Load the latest
            </Button>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          disabled={saving || !!recipientsError || keyMissing}
        >
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </form>
  );
};
