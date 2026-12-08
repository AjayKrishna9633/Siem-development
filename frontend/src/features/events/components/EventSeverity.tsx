import React from 'react';
import { SeverityBadge } from '@/components/ui/Badge.tsx';
import { levelToSeverity } from '@/lib/severity.ts';

// Severity from the Wazuh level (0-6 low, 7-11 medium, 12-14 high, 15 critical), with the level.
export const EventSeverity: React.FC<{ level: number }> = ({ level }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <SeverityBadge severity={levelToSeverity(level)} variant="outline" />
    <span className="font-mono text-[11px] text-muted" title="Wazuh rule level">
      {level}
    </span>
  </span>
);
