import React from 'react';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import { CHANGE_LABELS } from '../utils/fim.ts';
import type { FimChangeType } from '../types/fim.types.ts';

// Red stays for critical alerts: a deletion is orange.
const TONE = { added: 'success', modified: 'warning', deleted: 'high' } as const;

export const ChangeBadge: React.FC<{ change: FimChangeType }> = ({ change }) => (
  <StatusBadge tone={TONE[change]}>{CHANGE_LABELS[change]}</StatusBadge>
);
