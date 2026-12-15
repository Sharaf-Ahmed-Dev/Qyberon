import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { createNotificationsController } from './notifications.controller';
import { createNotificationsService, NotificationsService } from './notifications.service';

// Create the router for project notifications.
export function createNotificationsRouter(
  notificationsService: NotificationsService = createNotificationsService()
): Router {
  const router = Router({ mergeParams: true });
  const controller = createNotificationsController(notificationsService);

  router.use(authenticate);

  router.post('/channels', controller.createChannel);
  router.get('/channels', controller.listChannels);
  router.delete('/channels/:channelId', controller.deleteChannel);
  router.post('/channels/:channelId/test', controller.testChannel);
  router.get('/deliveries', controller.listDeliveries);

  return router;
}
