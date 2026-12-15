import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  createNotificationChannelSchema,
  notificationChannelParamsSchema,
  notificationsProjectParamsSchema,
} from './notifications.schema';
import { NotificationsService } from './notifications.service';

export interface NotificationsController {
  createChannel(req: Request, res: Response, next: NextFunction): Promise<void>;
  listChannels(req: Request, res: Response, next: NextFunction): Promise<void>;
  deleteChannel(req: Request, res: Response, next: NextFunction): Promise<void>;
  testChannel(req: Request, res: Response, next: NextFunction): Promise<void>;
  listDeliveries(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle requests for notification channels and delivery history.
export function createNotificationsController(
  notificationsService: NotificationsService
): NotificationsController {
  return {
    async createChannel(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = notificationsProjectParamsSchema.parse(req.params);
        const input = createNotificationChannelSchema.parse(req.body);
        const channel = await notificationsService.createChannel(userId, projectId, input);
        res.status(201).json({ channel });
      } catch (err: unknown) {
        next(err);
      }
    },

    async listChannels(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = notificationsProjectParamsSchema.parse(req.params);
        const channels = await notificationsService.listChannels(userId, projectId);
        res.status(200).json({ channels });
      } catch (err: unknown) {
        next(err);
      }
    },

    async deleteChannel(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, channelId } = notificationChannelParamsSchema.parse(req.params);
        await notificationsService.deleteChannel(userId, projectId, channelId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },

    async testChannel(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, channelId } = notificationChannelParamsSchema.parse(req.params);
        const delivery = await notificationsService.sendTestDelivery(
          userId,
          projectId,
          channelId
        );
        res.status(200).json({ delivery });
      } catch (err: unknown) {
        next(err);
      }
    },

    async listDeliveries(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = notificationsProjectParamsSchema.parse(req.params);
        const deliveries = await notificationsService.listDeliveries(userId, projectId);
        res.status(200).json({ deliveries });
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
