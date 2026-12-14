import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createCompatibilityController } from './compatibility.controller';
import {
  CompatibilityService,
  createCompatibilityService,
} from './compatibility.service';

// Create the router for compatibility APIs.
export function createCompatibilityRouter(
  compatibilityService: CompatibilityService = createCompatibilityService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createCompatibilityController(compatibilityService);

  router.use(authenticate);

  router.post('/suites', controller.createSuite);
  router.get('/suites', controller.listSuites);
  router.get('/suites/:suiteId', controller.getSuiteById);
  router.delete('/suites/:suiteId', controller.deleteSuite);

  router.post('/suites/:suiteId/runs', controller.runCheck);
  router.get('/suites/:suiteId/runs', controller.listRuns);
  router.get('/suites/:suiteId/runs/:runId', controller.getRunById);

  return router;
}
