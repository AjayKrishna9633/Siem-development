import { Router, type RequestHandler } from 'express';
import type { EventsController } from '../controllers/events.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { Permission } from '../../domain/enums/Permission.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

// Agent events (Wazuh alerts stored by the ingest service). Every role may read them.
export function eventsRoutes(controller: EventsController, authMiddleware: RequestHandler): Router {
  const router = Router();
  // A page view makes a few calls (list, paging, a detail or two); the budget only stops a script
  // from running heavy searches back to back.
  const limiter = createUserRateLimiter(120, 60, ErrorMessage.TOO_MANY_EVENT_REQUESTS);
  router.use(authMiddleware, authorize(Permission.ALERTS_VIEW), limiter);

  router.get('/', controller.list);
  router.get('/:id', controller.get);
  return router;
}
