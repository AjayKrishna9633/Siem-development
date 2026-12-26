import type { AlertSeverity } from '../enums/AlertSeverity.ts';
import type { AlertSource } from '../enums/AlertSource.ts';

import type { ALERT_LIFECYCLE_EVENTS } from '../constants/alerts.ts';
import { AlertStatus } from '../enums/AlertStatus.ts';

export type AlertChannel = 'email' | 'telegram';

export type AlertLifecycleEvent = (typeof ALERT_LIFECYCLE_EVENTS)[number];

// What a notification announces.
export type AlertNotificationEvent = 'created' | AlertLifecycleEvent;

// What a repeat of an announced alert is recognised by: the rule on an agent for Wazuh, the rule and
// what it grouped on for a SIEMple rule.
export type AlertCooldownKey =
  | { source: AlertSource.WAZUH; ruleId: string; agentId: string }
  | { source: AlertSource.RULE; ruleRef: string; groupKey: string };

export interface IAlertSettings {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: AlertSeverity;
  notifyEvents: AlertLifecycleEvent[];
  notifyChannelFailures: boolean;
  notifyDigest: boolean;
  digestThreshold: number;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  telegramTokenSet: boolean;
  // Which bot the token belongs to, when Telegram confirmed it.
  telegramBotUsername: string | null;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
}

// Whether a channel's messages are reaching people.
export type AlertChannelHealth = 'off' | 'no_data' | 'working' | 'degraded' | 'failing';

// A plain reading of a delivery error: what went wrong and what to do.
export interface IDeliveryErrorExplanation {
  cause: string;
  hint: string;
}

export type AlertAction =
  | { kind: 'status'; to: AlertStatus }
  | { kind: 'assign' }
  | { kind: 'note' }
  | { kind: 'escalate' };
