import type { IEnrollLimits } from './enroll.types.ts';

export const DEFAULT_ENROLL_LIMITS: IEnrollLimits = {
  status: { limit: 30, windowMs: 60_000 },
  page: { limit: 120, windowMs: 5 * 60_000 },
  script: { limit: 10, windowMs: 15 * 60_000 },
};
