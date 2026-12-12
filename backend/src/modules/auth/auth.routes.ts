import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createAuthController } from './auth.controller';
import { AuthService, createAuthService } from './auth.service';

// Create authentication routes and allow a custom AuthService for testing.
export function createAuthRouter(authService: AuthService = createAuthService()): Router {
  const router = Router();
  const controller = createAuthController(authService);

  router.post('/register', controller.register);
  router.post('/login', controller.login);
  router.post('/logout', authenticate, controller.logout);
  router.get('/me', authenticate, controller.me);

  return router;
}
