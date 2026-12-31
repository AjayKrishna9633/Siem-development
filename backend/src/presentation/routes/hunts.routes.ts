import { Router, type RequestHandler } from 'express';
import type { HuntsController } from '../controllers/hunts.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { Permission } from '../../domain/enums/Permission.ts';

// Searching events by rule conditions. Every role may read events.
export function huntsRoutes(controller: HuntsController, authMiddleware: RequestHandler): Router {
  const router = Router();
  // Each one can read up to 90 days of events.
  const searches = createUserRateLimiter(30, 60, ErrorMessage.TOO_MANY_HUNTS);
  router.use(authMiddleware, authorize(Permission.ALERTS_VIEW));

  // A POST that only reads: conditions are nested, so they go in the body.
  router.post('/search', searches, controller.search);
  return router;
}
