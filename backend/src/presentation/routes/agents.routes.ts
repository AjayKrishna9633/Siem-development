import { Router, type RequestHandler } from 'express';
import type { AgentsController } from '../controllers/agents.controller.ts';
import type { AgentFimController } from '../controllers/agent-fim.controller.ts';
import type { AgentScaController } from '../controllers/agent-sca.controller.ts';
import type { AgentOverviewController } from '../controllers/agent-overview.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { Permission } from '../../domain/enums/Permission.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

export function agentsRoutes(
  controller: AgentsController,
  authMiddleware: RequestHandler,
  fim: AgentFimController,
  sca: AgentScaController,
  overview: AgentOverviewController,
): Router {
  const router = Router();
  router.use(authMiddleware);

  const checkLimiter = createUserRateLimiter(1, 3, ErrorMessage.TOO_MANY_ENROLLMENT_CHECKS);
  const linkLimiter = createUserRateLimiter(10, 60, ErrorMessage.TOO_MANY_ENROLLMENT_LINKS);
  const canManage = authorize(Permission.AGENTS_MANAGE);
  const addressLimiter = createUserRateLimiter(20, 60, ErrorMessage.TOO_MANY_ADDRESS_CHECKS);

  router.get('/', authorize(Permission.AGENTS_VIEW), controller.list);
  const overviewLimiter = createUserRateLimiter(
    120,
    60,
    ErrorMessage.TOO_MANY_AGENT_OVERVIEW_REQUESTS,
  );
  router.get(
    '/overview',
    authorize(Permission.AGENTS_VIEW),
    authorize(Permission.ALERTS_VIEW),
    overviewLimiter,
    overview.get,
  );
  router.get('/groups', authorize(Permission.AGENTS_MANAGE), controller.groups);
  router.get('/server-address', canManage, addressLimiter, controller.serverAddress);
  router.post('/enroll-command', authorize(Permission.AGENTS_MANAGE), controller.enrollCommand);
  router.get(
    '/enrollment-check',
    authorize(Permission.AGENTS_MANAGE),
    checkLimiter,
    controller.enrollmentCheck,
  );

  router.post('/enrollment-links', canManage, linkLimiter, controller.createEnrollmentLink);
  router.get('/enrollment-links', canManage, controller.listEnrollmentLinks);
  router.delete('/enrollment-links/:id', canManage, controller.revokeEnrollmentLink);
  router.post(
    '/enrollment-links/:id/reissue',
    canManage,
    linkLimiter,
    controller.reissueEnrollmentLink,
  );

  // The detail page. Last, so the fixed paths above never reach /:id. Each page view makes a few
  // calls (header, overview, a tab, then paging and search), so the budget is generous; it only
  // stops a script from hammering the Wazuh manager through SIEMple.
  const canView = authorize(Permission.AGENTS_VIEW);
  const inventoryLimiter = createUserRateLimiter(120, 60, ErrorMessage.TOO_MANY_INVENTORY_REQUESTS);
  router.get('/:id', canView, inventoryLimiter, controller.get);
  router.get('/:id/inventory/:section', canView, inventoryLimiter, controller.inventory);
  // Removing an agent: admins, with a small budget like the other admin actions.
  const removeLimiter = createUserRateLimiter(10, 60, ErrorMessage.TOO_MANY_AGENT_REMOVALS);
  router.delete('/:id', canManage, removeLimiter, controller.remove);

  // File integrity: what the agent's FIM tracks, its last scan (read under the inventory budget)
  // and Scan now (admins, and a small budget of its own: each one makes the agent rescan).
  const scanLimiter = createUserRateLimiter(6, 60, ErrorMessage.TOO_MANY_FIM_SCANS);
  router.get('/:id/fim', canView, inventoryLimiter, fim.files);
  router.get('/:id/fim/last-scan', canView, inventoryLimiter, fim.lastScan);
  router.get('/:id/fim/capabilities', canView, inventoryLimiter, fim.capabilities);
  router.post('/:id/fim/scan', canManage, scanLimiter, fim.startScan);

  // Configuration assessment (SCA): read only. Wazuh has no "scan now" for it, so there is no
  // write route.
  router.get('/:id/sca', canView, inventoryLimiter, sca.policies);
  router.get('/:id/sca/:policyId/checks', canView, inventoryLimiter, sca.checks);
  router.get('/:id/sca/:policyId/history', canView, inventoryLimiter, sca.history);

  return router;
}
