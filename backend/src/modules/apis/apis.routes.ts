import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createApisController } from './apis.controller';
import { ApisService, createApisService } from './apis.service';

// Create the router for handling API requests inside a project.
export function createApisRouter(apisService: ApisService = createApisService()): Router {
  const router = Router({ mergeParams: true });
  const controller = createApisController(apisService);

  router.use(authenticate);

  router.post('/', controller.create);
  router.get('/', controller.list);
  router.get('/:apiId', controller.getById);
  router.patch('/:apiId', controller.update);
  router.delete('/:apiId', controller.remove);

  router.put('/:apiId/environments/:environment', controller.upsertEnvironment);
  router.delete('/:apiId/environments/:environment', controller.removeEnvironment);

  return router;
}
