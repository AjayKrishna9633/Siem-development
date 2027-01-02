import { Router, type RequestHandler } from 'express';
import type { SavedHuntsController } from '../controllers/saved-hunts.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { Permission } from '../../domain/enums/Permission.ts';

// Everyone keeps their own. The use cases check whose hunt it is, and who may stop sharing it.
export function savedHuntsRoutes(
  controller: SavedHuntsController,
  authMiddleware: RequestHandler,
): Router {
  const router = Router();
  const reads = createUserRateLimiter(120, 60, ErrorMessage.TOO_MANY_SAVED_HUNT_REQUESTS);
  const writes = createUserRateLimiter(60, 60, ErrorMessage.TOO_MANY_SAVED_HUNT_REQUESTS);
  router.use(authMiddleware, authorize(Permission.ALERTS_VIEW));

  router.get('/', reads, controller.list);
  router.post('/', writes, controller.save);
  router.put('/:id', writes, controller.update);
  router.delete('/:id', writes, controller.delete);
  router.post('/:id/unshare', writes, controller.unshare);
  return router;
}
