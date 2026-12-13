import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createProjectsController } from './projects.controller';
import { createProjectsService, ProjectsService } from './projects.service';

// Create the project router and protect all routes with JWT authentication.
export function createProjectsRouter(
  projectsService: ProjectsService = createProjectsService()
): Router {
  const router = Router();
  const controller = createProjectsController(projectsService);

  router.use(authenticate);

  router.post('/', controller.create);
  router.get('/', controller.list);
  router.get('/:projectId', controller.getById);
  router.patch('/:projectId', controller.update);
  router.delete('/:projectId', controller.remove);

  return router;
}
