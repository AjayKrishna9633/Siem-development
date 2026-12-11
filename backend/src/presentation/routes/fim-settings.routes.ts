import { Router, type RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { FimSettingsController } from '../controllers/fim-settings.controller.ts';
import { authorize } from '../middlewares/auth.middleware.ts';
import { Permission } from '../../domain/enums/Permission.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';

// Each save makes every agent in the group reload its configuration, so saves are limited per
// admin. Mounted after auth.
const saveLimiter = () =>
  rateLimit({
    windowMs: 60_000,
    limit: 10,
    keyGenerator: (req) => req.user?.userId ?? ipKeyGenerator(req.ip ?? ''),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      success: false,
      statusCode: 429,
      message: ErrorMessage.TOO_MANY_FIM_SETTINGS_SAVES,
      data: null,
    },
  });

// Under Settings in the UI, but agents.manage: the paths change what every agent watches.
export function fimSettingsRoutes(
  controller: FimSettingsController,
  authMiddleware: RequestHandler,
): Router {
  const router = Router();
  router.use(authMiddleware, authorize(Permission.AGENTS_MANAGE));

  router.get('/', controller.get);
  router.put('/', saveLimiter(), controller.update);

  return router;
}
