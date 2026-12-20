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
  router.post(
    '/delivery/resend',
    createUserRateLimiter(3, 15 * 60, ErrorMessage.TOO_MANY_ALERT_RESENDS),
    controller.resend,
  );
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
  // POST because the token typed in the form travels in the body, not the URL.
  router.post(
    '/telegram/chats',
    createUserRateLimiter(10, 15 * 60, ErrorMessage.TOO_MANY_TELEGRAM_CHAT_LOOKUPS),
    controller.telegramChats,
  );
  router.post(
    '/telegram/check',
    createUserRateLimiter(10, 15 * 60, ErrorMessage.TOO_MANY_TELEGRAM_TOKEN_CHECKS),
    controller.telegramCheck,
  );
  return router;
}
