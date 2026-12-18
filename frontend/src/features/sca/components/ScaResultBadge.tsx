import React from 'react';
import { StatusBadge } from '@/components/ui/Badge.tsx';
import { RESULT_LABEL } from '../utils/sca.ts';
import type { ScaResult } from '../types/sca.types.ts';

const TONE = {
  passed: 'success',
  failed: 'danger',
  not_applicable: 'neutral',
} as const satisfies Record<ScaResult, 'success' | 'danger' | 'neutral'>;

export const ScaResultBadge: React.FC<{ result: ScaResult }> = ({ result }) => (
  <StatusBadge tone={TONE[result]}>{RESULT_LABEL[result]}</StatusBadge>
);
