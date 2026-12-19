import { Router, type RequestHandler } from 'express';
import type { AlertSettingsController } from '../controllers/alert-settings.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { createUserRateLimiter } from '../http/rate-limit.ts';
import { Permission } from '../../domain/enums/Permission.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

export function alertSettingsRoutes(
  controller: AlertSettingsController,
  authMiddleware: RequestHandler,
): Router {
  const router = Router();
  router.use(authMiddleware, authorize(Permission.SETTINGS_MANAGE));

  router.get('/', controller.get);
  router.get('/delivery', controller.delivery);
  router.put(
    '/',
    createUserRateLimiter(10, 60, ErrorMessage.TOO_MANY_ALERT_SETTINGS_SAVES),
    controller.update,
  );
  router.post(
    '/test',
    createUserRateLimiter(5, 15 * 60, ErrorMessage.TOO_MANY_ALERT_NOTIFICATION_TESTS),
    controller.test,
  );
  return router;
}
