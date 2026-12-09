import { Router, type RequestHandler } from 'express';
import type { FimController } from '../controllers/fim.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { Permission } from '../../domain/enums/Permission.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

// File integrity monitoring. Reading changes is open to every role, like events.
export function fimRoutes(controller: FimController, authMiddleware: RequestHandler): Router {
  const router = Router();
  const limiter = createUserRateLimiter(120, 60, ErrorMessage.TOO_MANY_EVENT_REQUESTS);
  router.use(authMiddleware, authorize(Permission.ALERTS_VIEW), limiter);

  router.get('/changes', controller.listChanges);
  router.get('/changes/:id', controller.getChange);
  return router;
}
