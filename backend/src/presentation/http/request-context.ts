import type { Request } from 'express';
import type { IRequestContext } from '../../application/interfaces/services/request-context.provider.interface.ts';
import { normalizeClientIp } from '../../domain/policies/client-ip.policy.ts';

const USER_AGENT_MAX = 512;

export const requestContextFrom = (req: Request): IRequestContext => ({
  // Stored as a.b.c.d, never ::ffff:a.b.c.d, the same as the enrollment service.
  ip: normalizeClientIp(req.ip),
  userAgent: req.get('user-agent')?.slice(0, USER_AGENT_MAX) ?? null,
});
