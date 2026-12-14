import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createVersionsController } from './versions.controller';
import { createVersionsService, VersionsService } from './versions.service';

// Create a router to handle API versions for a specific project and API.
export function createVersionsRouter(
  versionsService: VersionsService = createVersionsService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createVersionsController(versionsService);

  router.use(authenticate);

  router.get('/', controller.list);
  // Add the /compare route before /:versionId so Express handles it correctly.
  router.get('/compare', controller.compare);
  router.get('/:versionId', controller.getById);

  return router;
}
