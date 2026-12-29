import type { Severity } from '@/lib/severity.ts';

export const agentPath = (wazuhId: string): string => `/agents/${encodeURIComponent(wazuhId)}`;

export const agentScorePath = (wazuhId: string): string => `${agentPath(wazuhId)}?tab=sca`;

export const agentEventsPath = (wazuhId: string): string =>
  `/events?${new URLSearchParams({ agent: wazuhId })}`;

// The counts have no time limit, but the Alerts page shows 30 days unless told otherwise. 90 is
// the most it can show.
export const alertsPath = (severity: Severity, wazuhId?: string): string =>
  `/alerts?${new URLSearchParams({
    ...(wazuhId && { agent: wazuhId }),
    severity,
    range: '90d',
  })}`;
