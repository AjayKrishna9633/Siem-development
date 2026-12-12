import React from 'react';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import type { AlertStatus } from '../types/alert.types.ts';
import { STATUS_LABELS, STATUS_TONE } from '../utils/workflow.ts';

export const AlertStatusBadge: React.FC<{ status: AlertStatus }> = ({ status }) => (
  <StatusBadge tone={STATUS_TONE[status]} dot>
    {STATUS_LABELS[status]}
  </StatusBadge>
);

export const EscalatedBadge: React.FC = () => <StatusBadge tone="high">Escalated</StatusBadge>;
