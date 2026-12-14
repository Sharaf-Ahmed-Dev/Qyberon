import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createChangesController } from './changes.controller';
import { ChangesService, createChangesService } from './changes.service';

// Create the router for handling API version comparison requests.
export function createChangesRouter(
  changesService: ChangesService = createChangesService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createChangesController(changesService);

  router.use(authenticate);

  router.post('/', controller.runComparison);
  router.get('/', controller.list);
  router.get('/:comparisonId', controller.getById);

  return router;
}
