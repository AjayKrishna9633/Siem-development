import React from 'react';
import { StatTiles } from '@/components/common/StatTiles.tsx';
import type { IAlertSummary } from '../types/alert.types.ts';

export const AlertKpis: React.FC<{ summary: IAlertSummary | null; loading: boolean }> = ({
  summary,
  loading,
}) => (
  <StatTiles
    loading={loading || !summary}
    stats={[
      { label: 'Open critical', value: summary?.open.critical ?? 0 },
      { label: 'Open high', value: summary?.open.high ?? 0 },
      {
        label: 'Open medium and low',
        value: (summary?.open.medium ?? 0) + (summary?.open.low ?? 0),
      },
      { label: 'Unassigned', value: summary?.unassigned ?? 0 },
      { label: 'Escalated', value: summary?.escalated ?? 0 },
      { label: 'Assigned to me', value: summary?.assignedToMe ?? 0 },
    ]}
  />
);
