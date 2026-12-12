import type { Severity } from '@/lib/severity.ts';

export const NOTIFY_SEVERITY_OPTIONS: { value: Severity; label: string }[] = [
  { value: 'low', label: 'Low and above (every alert)' },
  { value: 'medium', label: 'Medium and above (level 7+)' },
  { value: 'high', label: 'High and above (level 12+)' },
  { value: 'critical', label: 'Critical only (level 15+)' },
];
