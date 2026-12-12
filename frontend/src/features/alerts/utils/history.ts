import type { AlertStatus, IAlertHistoryEntry } from '../types/alert.types.ts';
import { STATUS_LABELS } from './workflow.ts';

const statusLabel = (value: unknown): string =>
  typeof value === 'string' && value in STATUS_LABELS
    ? STATUS_LABELS[value as AlertStatus]
    : String(value);

const field = (metadata: Record<string, unknown>, side: 'before' | 'after', key: string) => {
  const part = metadata[side];
  return part && typeof part === 'object' ? (part as Record<string, unknown>)[key] : undefined;
};

export const describeHistory = (entry: IAlertHistoryEntry): string => {
  const m = entry.metadata;
  switch (entry.action) {
    case 'alert.status.changed':
      return `Status ${statusLabel(field(m, 'before', 'status'))} → ${statusLabel(field(m, 'after', 'status'))}`;
    case 'alert.assigned': {
      const name = field(m, 'after', 'assigneeName');
      return typeof name === 'string' ? `Assigned to ${name}` : 'Unassigned';
    }
    case 'alert.escalated':
      return 'Escalated';
    case 'alert.note.added':
      return 'Added a note';
    default:
      return entry.action;
  }
};
