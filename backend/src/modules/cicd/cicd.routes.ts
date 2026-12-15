import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createCicdController } from './cicd.controller';
import { CicdService, createCicdService } from './cicd.service';

// Create protected routes to manage CI/CD API keys and check history for a project.
export function createCicdProjectRouter(cicdService: CicdService = createCicdService()): Router {
  const router = Router({ mergeParams: true });
  const controller = createCicdController(cicdService);

  router.use(authenticate);

  router.post('/keys', controller.createApiKey);
  router.get('/keys', controller.listApiKeys);
  router.delete('/keys/:keyId', controller.revokeApiKey);
  router.get('/apis/:apiId/runs', controller.listCheckRuns);

  return router;
}

// Create an API-key-protected route to run CI/CD compatibility checks.
export function createCicdGateRouter(cicdService: CicdService = createCicdService()): Router {
  const router = Router();
  const controller = createCicdController(cicdService);

  router.post('/check', controller.runGateCheck);

  return router;
}
