import { AlertSeverity } from '../enums/AlertSeverity.ts';

// Same bands as the Events page (frontend/src/lib/severity.ts).
export const severityForLevel = (level: number): AlertSeverity => {
  if (level >= 15) return AlertSeverity.CRITICAL;
  if (level >= 12) return AlertSeverity.HIGH;
  if (level >= 7) return AlertSeverity.MEDIUM;
  return AlertSeverity.LOW;
};
