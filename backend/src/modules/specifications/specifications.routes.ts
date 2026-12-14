import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createSpecificationsController } from './specifications.controller';
import {
  createSpecificationsService,
  SpecificationsService,
} from './specifications.service';

// Create a router to handle API specifications for a specific project and API.
export function createSpecificationsRouter(
  specificationsService: SpecificationsService = createSpecificationsService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createSpecificationsController(specificationsService);

  router.use(authenticate);

  router.post('/', controller.upload);

  return router;
}
