import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createConsumersController } from './consumers.controller';
import { ConsumersService, createConsumersService } from './consumers.service';

// Creates the router for managing consumers in a project.
export function createConsumersRouter(
  consumersService: ConsumersService = createConsumersService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createConsumersController(consumersService);

  router.use(authenticate);

  router.post('/', controller.create);
  router.get('/', controller.list);
  router.get('/:consumerId', controller.getById);
  router.delete('/:consumerId', controller.remove);

  router.post('/:consumerId/dependencies', controller.addDependency);
  router.delete('/:consumerId/dependencies/:dependencyId', controller.removeDependency);

  return router;
}
