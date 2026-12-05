import type { Severity } from '@/lib/severity.ts';
import type { EventRange } from '../types/event.types.ts';

export const RANGE_OPTIONS: EventRange[] = ['1h', '24h', '7d', '30d', 'custom'];

// The lowest Wazuh level of each severity (lib/severity.ts maps levels the same way).
export const SEVERITY_MIN_LEVEL: Record<Severity, number> = {
  low: 0,
  medium: 7,
  high: 12,
  critical: 15,
};

export const SEVERITY_OPTIONS: { value: Severity; label: string }[] = [
  { value: 'medium', label: 'Medium and above' },
  { value: 'high', label: 'High and above' },
  { value: 'critical', label: 'Critical only' },
];

// Wazuh rule groups analysts filter by most. Any other group can still be filtered by clicking
// it on an event.
export const COMMON_GROUPS: { value: string; label: string }[] = [
  { value: 'authentication_failed', label: 'Failed logins' },
  { value: 'authentication_failures', label: 'Repeated failed logins' },
  { value: 'authentication_success', label: 'Successful logins' },
  { value: 'invalid_login', label: 'Logins as unknown users' },
  { value: 'sudo', label: 'sudo' },
  { value: 'adduser', label: 'User and group changes' },
  { value: 'syscheck', label: 'File integrity' },
  { value: 'sca', label: 'Configuration checks (SCA)' },
  { value: 'config_changed', label: 'Configuration changes' },
  { value: 'windows', label: 'Windows events' },
  { value: 'ossec', label: 'Wazuh itself' },
];
