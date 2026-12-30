import { Router, type RequestHandler } from 'express';
import type { DetectionRulesController } from '../controllers/detection-rules.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { Permission } from '../../domain/enums/Permission.ts';

// The use cases add audit.view for writing a custom rule over the audit log, and for testing any.
export function detectionRulesRoutes(
  controller: DetectionRulesController,
  authMiddleware: RequestHandler,
): Router {
  const router = Router();
  const reads = createUserRateLimiter(120, 60, ErrorMessage.TOO_MANY_RULE_REQUESTS);
  const writes = createUserRateLimiter(60, 60, ErrorMessage.TOO_MANY_RULE_CHANGES);
  // Each one reads up to a week of events.
  const previews = createUserRateLimiter(10, 60, ErrorMessage.TOO_MANY_RULE_PREVIEWS);
  const edit = authorize(Permission.RULES_EDIT);
  router.use(authMiddleware, authorize(Permission.ALERTS_VIEW));

  router.get('/', reads, controller.list);
  router.get('/mitre', reads, controller.coverage);
  router.get('/:id', reads, controller.get);
  router.post('/', edit, writes, controller.create);
  router.post('/preview', edit, previews, controller.preview);
  router.put('/:id', edit, writes, controller.update);
  router.post('/:id/enable', edit, writes, controller.enable);
  router.post('/:id/disable', edit, writes, controller.disable);
  router.post('/:id/archive', edit, writes, controller.archive);
  return router;
}
