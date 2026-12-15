import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createMonitoringController } from './monitoring.controller';
import { createMonitoringService, MonitoringService } from './monitoring.service';

// Create the router for API health monitors under a project and API.
export function createMonitoringRouter(
  monitoringService: MonitoringService = createMonitoringService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createMonitoringController(monitoringService);

  router.use(authenticate);

  router.post('/', controller.createMonitor);
  router.get('/', controller.listMonitors);
  router.delete('/:monitorId', controller.deleteMonitor);
  router.post('/:monitorId/check', controller.runCheck);
  router.get('/:monitorId/results', controller.listResults);

  return router;
}
