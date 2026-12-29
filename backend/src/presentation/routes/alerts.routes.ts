import { Router, type RequestHandler } from 'express';
import type { AlertsController } from '../controllers/alerts.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { Permission } from '../../domain/enums/Permission.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

// The use cases add close_fp and work_escalated where the alert needs them.
export function alertsRoutes(controller: AlertsController, authMiddleware: RequestHandler): Router {
  const router = Router();
  const reads = createUserRateLimiter(120, 60, ErrorMessage.TOO_MANY_ALERT_REQUESTS);
  const writes = createUserRateLimiter(60, 60, ErrorMessage.TOO_MANY_ALERT_CHANGES);
  const triage = authorize(Permission.ALERTS_TRIAGE);
  router.use(authMiddleware, authorize(Permission.ALERTS_VIEW));

  router.get('/', reads, controller.list);
  router.get('/mitre', reads, controller.techniques);
  router.get('/summary', reads, controller.summary);
  router.get('/assignees', triage, reads, controller.assignees);
  router.get('/:id', reads, controller.get);
  router.get('/:id/events', reads, controller.events);
  router.get('/:id/history', reads, controller.history);
  router.patch('/:id/status', triage, writes, controller.changeStatus);
  router.patch('/:id/assignee', triage, writes, controller.assign);
  router.post('/:id/escalate', triage, writes, controller.escalate);
  router.post('/:id/notes', triage, writes, controller.addNote);
  return router;
}
