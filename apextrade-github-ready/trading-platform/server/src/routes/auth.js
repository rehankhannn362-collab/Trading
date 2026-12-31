import { Router } from 'express';
import { createAuthController } from '../controllers/authController.js';
import { authService as defaultAuthService } from '../services/authService.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { createAuthRateLimit } from '../middleware/authRateLimit.js';

export function createAuthRouter(service = defaultAuthService) {
  const router = Router();
  const authController = createAuthController(service);
  const requireAuth = createRequireAuth(service);
  const limitRegistration = createAuthRateLimit({ limit: 5 });
  const limitLogin = createAuthRateLimit({ limit: 10 });

  router.post('/register', limitRegistration, authController.register);
  router.post('/login', limitLogin, authController.login);
  router.get('/me', requireAuth, authController.me);
  router.post('/logout', requireAuth, authController.logout);

  return router;
}

export default createAuthRouter();
