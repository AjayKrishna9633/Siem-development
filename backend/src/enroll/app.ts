import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { DataSource } from 'typeorm';
import type { ILogger } from '../application/interfaces/services/logger.interface.ts';
import type { ISecretCipher } from '../application/interfaces/services/secret-cipher.service.interface.ts';
import { AgentArch, AgentOs } from '../domain/enums/AgentOs.ts';
import { AuditAction } from '../domain/enums/AuditAction.ts';
import { agentKeyAad } from '../domain/policies/enrollment-link.policy.ts';
import { ENROLL_ATTEMPTS, type EnrollAttemptAction } from '../domain/constants/enroll-attempts.ts';
import { buildInstallScript } from '../shared/agent-install/install-script.ts';
import { normalizeClientIp } from '../domain/policies/client-ip.policy.ts';
import { EnrollmentStore } from './enrollment-store.ts';
import { renderEnrollPage, type PageState } from './page.ts';
import type { IOneLinerTls } from '../shared/agent-install/one-liner.ts';

export interface IRateBudget {
  limit: number;
  windowMs: number;
}

// Separate budgets per client IP. Agents reach this service directly (no proxy), so the IP is the
// real one. A page polling /status every 5 seconds uses 12 a minute.
export interface IEnrollLimits {
  status: IRateBudget;
  page: IRateBudget;
  script: IRateBudget;
}

export const DEFAULT_ENROLL_LIMITS: IEnrollLimits = {
  status: { limit: 30, windowMs: 60_000 },
  page: { limit: 120, windowMs: 5 * 60_000 },
  script: { limit: 10, windowMs: 15 * 60_000 },
};

export interface IEnrollAppDeps {
  db: DataSource;
  logger: ILogger;
  cipher: ISecretCipher;
  // Where the installed agent connects: WAZUH_PUBLIC_ADDRESS.
  managerAddress: string | undefined;
  // This service's own https:// address, for the copyable commands on the page.
  publicUrl: string | undefined;
  // How the copyable commands pin this service's certificate (none without TLS).
  tls?: IOneLinerTls;
  limits?: Partial<IEnrollLimits>;
  // The container's default gateway. Requests from it mean Docker hides the real client IPs.
  gatewayIp?: string | null;
}

// The page's stylesheet and script: real files next to the build (backend/enroll-assets), read
// once at start-up and served from memory.
const ASSETS_DIR = join(import.meta.dirname, '..', '..', 'enroll-assets');
const loadAsset = (name: string): string => readFileSync(join(ASSETS_DIR, name), 'utf8');

// Only this service's own files, never a frame, never a <base> or form posting elsewhere.
export const ENROLL_CSP =
  "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// One response for every link that can't be used, whatever the reason (unknown, expired, revoked,
// script already downloaded) and for every unknown route, so none of them can be told apart.
const NOT_FOUND_BODY = JSON.stringify({ message: 'This link is not valid.' });
const sendNotFound = (res: Response): void => {
  res.status(404).type('application/json').send(NOT_FOUND_BODY);
};

const TOO_MANY_BODY = JSON.stringify({
  message: 'Too many requests. Wait a few minutes and try again.',
});
const UNAVAILABLE_BODY = { message: 'This link cannot be used right now. Try again later.' };

const OS_VALUES = new Set<string>(Object.values(AgentOs));
const ARCH_VALUES = new Set<string>(Object.values(AgentArch));

export const createEnrollApp = ({
  db,
  logger,
  cipher,
  managerAddress,
  publicUrl,
  tls,
  limits,
  gatewayIp,
}: IEnrollAppDeps): Express => {
  const app = express();
  const store = new EnrollmentStore(db);
  const css = loadAsset('enroll.css');
  const js = loadAsset('enroll.js');
  const budgets: IEnrollLimits = { ...DEFAULT_ENROLL_LIMITS, ...limits };

  // Every attempt goes to the service's own log and, through enroll_record_attempt(), to the
  // audit log. Neither ever gets the token, its hash or the request URL.
  const record = async (
    req: Request,
    action: EnrollAttemptAction,
    pendingAgentId: string | null,
  ): Promise<void> => {
    const ip = normalizeClientIp(req.ip);
    logger.info('Enrollment attempt', { action, outcome: ENROLL_ATTEMPTS[action].outcome, ip });
    try {
      await store.recordAttempt(action, pendingAgentId, ip, req.get('user-agent') ?? null);
    } catch (err) {
      logger.error('Could not write an enrollment attempt to the audit log', {
        action,
        reason: err instanceof Error ? err.message : 'unknown',
      });
    }
  };

  // A refused link answers the same 404 whatever the reason; the reason goes to the audit log.
  const refuse = async (req: Request, res: Response, tokenHash: string): Promise<void> => {
    const { action, pendingAgentId } = await store.diagnose(tokenHash);
    await record(req, action, pendingAgentId);
    sendNotFound(res);
  };

  // No RateLimit-* headers: their counts would tell the generic 404s apart. A burst of refused
  // requests is logged once per IP per window, on the first one over the limit.
  const limiter = ({ limit, windowMs }: IRateBudget) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: false,
      legacyHeaders: false,
      keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
      handler: (req, res) => {
        const used = (req as Request & { rateLimit?: { used: number } }).rateLimit?.used;
        const respond = () => res.status(429).type('application/json').send(TOO_MANY_BODY);
        if (used === limit + 1) {
          void record(req, AuditAction.ENROLL_RATE_LIMITED, null).finally(respond);
        } else {
          respond();
        }
      },
    });
  const statusLimiter = limiter(budgets.status);
  const pageLimiter = limiter(budgets.page);
  const scriptLimiter = limiter(budgets.script);

  // Docker Desktop (and other setups that forward published ports through a proxy) hands every
  // connection over from the gateway: then the per-IP limits and the audit IPs cover all clients
  // together. Said once, at the first such request.
  let gatewayWarned = false;
  app.use('/e', (req: Request, _res: Response, next: NextFunction) => {
    if (!gatewayWarned && gatewayIp && normalizeClientIp(req.ip) === gatewayIp) {
      gatewayWarned = true;
      logger.warn(
        "Requests arrive from the container's default gateway: client IPs aren't visible, so the per-IP rate limits and the audit IPs cover all clients together. Use Linux Docker Engine for real deployments, or raise ENROLL_RATE_LIMIT_* in .env",
        { gatewayIp },
      );
    }
    next();
  });

  app.disable('x-powered-by');
  app.disable('etag');
  // Helmet's defaults, with the CSP replaced by the exact policy above. It already sends
  // Referrer-Policy: no-referrer and X-Content-Type-Options: nosniff.
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set('Content-Security-Policy', ENROLL_CSP);
    // Nothing here may be cached: every response is about a secret link.
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '4kb' }));

  app.get('/enroll/health', async (_req: Request, res: Response) => {
    try {
      await db.query('SELECT 1');
      res.status(200).json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.get('/e/assets/enroll.css', pageLimiter, (_req: Request, res: Response) => {
    res.status(200).type('text/css; charset=utf-8').send(css);
  });
  app.get('/e/assets/enroll.js', pageLimiter, (_req: Request, res: Response) => {
    res.status(200).type('text/javascript; charset=utf-8').send(js);
  });

  app.get('/e/:token', pageLimiter, async (req: Request<{ token: string }>, res: Response) => {
    const token = req.params.token;
    const tokenHash = store.hashToken(token);
    const link = await store.findLink(tokenHash);
    if (!link) return refuse(req, res, tokenHash);
    await record(req, AuditAction.ENROLL_PAGE_OPENED, link.pendingAgentId);
    const state: PageState =
      link.status === 'connected' ? 'connected' : link.scriptDownloaded ? 'used' : 'fresh';
    res
      .status(200)
      .type('html')
      .send(
        renderEnrollPage({
          token,
          agentName: link.agentName,
          state,
          os: link.os,
          arch: link.arch,
          publicUrl: publicUrl ?? null,
          ...(tls && { tls }),
        }),
      );
  });

  // Successful polls aren't logged: an open page asks every 5 seconds.
  app.get(
    '/e/:token/status',
    statusLimiter,
    async (req: Request<{ token: string }>, res: Response) => {
      const tokenHash = store.hashToken(req.params.token);
      const status = await store.findStatus(tokenHash);
      if (!status) return refuse(req, res, tokenHash);
      res.status(200).json({ status });
    },
  );

  app.get(
    '/e/:token/script',
    scriptLimiter,
    async (req: Request<{ token: string }>, res: Response) => {
      // Checked before the link is touched, so a typo doesn't use up the one download.
      const os = typeof req.query.os === 'string' ? req.query.os : '';
      const arch = typeof req.query.arch === 'string' ? req.query.arch : undefined;
      if (!OS_VALUES.has(os) || (arch !== undefined && !ARCH_VALUES.has(arch))) {
        await record(req, AuditAction.ENROLL_BAD_REQUEST, null);
        res.status(400).json({ message: 'Choose os=windows, linux-deb or linux-rpm.' });
        return;
      }

      // Checked before the claim, so the link isn't used up by a script that couldn't be built.
      if (!managerAddress) {
        logger.error('WAZUH_PUBLIC_ADDRESS is not set: install scripts cannot be built');
        await record(req, AuditAction.ENROLL_UNAVAILABLE, null);
        res.status(503).json(UNAVAILABLE_BODY);
        return;
      }

      const tokenHash = store.hashToken(req.params.token);
      let claimedAgentId: string | null = null;
      let script: ReturnType<typeof buildInstallScript> | null;
      try {
        script = await store.claimScript(tokenHash, (agent) => {
          claimedAgentId = agent.pendingAgentId;
          return buildInstallScript({
            os: os as AgentOs,
            arch: os === AgentOs.WINDOWS ? null : ((arch as AgentArch | undefined) ?? agent.arch),
            agentVersion: agent.agentVersion,
            managerAddress,
            agentName: agent.agentName,
            agentKey: cipher.decrypt(agent.agentKey, agentKeyAad(agent.pendingAgentId)),
          });
        });
      } catch (err) {
        // The claim was rolled back, so the link still works once the cause is fixed. Only the
        // error's message is logged: database and cipher errors never contain the key or token.
        logger.error(
          'Could not build an install script (is ENROLL_KEY_SECRET the same as the API?)',
          { reason: err instanceof Error ? err.message : 'unknown' },
        );
        await record(req, AuditAction.ENROLL_UNAVAILABLE, null);
        res.status(503).json(UNAVAILABLE_BODY);
        return;
      }
      if (!script) return refuse(req, res, tokenHash);

      await record(req, AuditAction.ENROLL_SCRIPT_DOWNLOADED, claimedAgentId);
      res
        .status(200)
        .type(script.contentType)
        .set('Content-Disposition', `attachment; filename="${script.fileName}"`)
        .send(script.body);
    },
  );

  app.use((_req: Request, res: Response) => sendNotFound(res));

  // Logs the error's message only: request URLs carry tokens.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error('Unhandled error', { reason: err instanceof Error ? err.message : 'unknown' });
    res.status(500).json({ message: 'Something went wrong' });
  });

  return app;
};
