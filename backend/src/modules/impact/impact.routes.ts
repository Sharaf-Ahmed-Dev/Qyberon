import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createImpactController } from './impact.controller';
import { createImpactService, ImpactService } from './impact.service';

// Creates the router for checking the impact of API changes on consumers.
export function createImpactRouter(
  impactService: ImpactService = createImpactService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createImpactController(impactService);

  router.use(authenticate);

  router.get('/', controller.getComparisonImpact);

  return router;
}
