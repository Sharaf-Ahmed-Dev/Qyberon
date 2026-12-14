import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  addEndpointDependencySchema,
  consumerDependencyParamsSchema,
  consumerItemParamsSchema,
  createConsumerSchema,
  projectConsumersParamsSchema,
} from './consumers.schema';
import { ConsumersService } from './consumers.service';

export interface ConsumersController {
  create(req: Request, res: Response, next: NextFunction): Promise<void>;
  list(req: Request, res: Response, next: NextFunction): Promise<void>;
  getById(req: Request, res: Response, next: NextFunction): Promise<void>;
  remove(req: Request, res: Response, next: NextFunction): Promise<void>;
  addDependency(req: Request, res: Response, next: NextFunction): Promise<void>;
  removeDependency(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handles requests for adding consumers and linking them to API endpoints.
export function createConsumersController(
  consumersService: ConsumersService
): ConsumersController {
  return {
    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectConsumersParamsSchema.parse(req.params);
        const input = createConsumerSchema.parse(req.body);
        const consumer = await consumersService.createConsumer(userId, projectId, input);
        res.status(201).json({ consumer });
      } catch (err: unknown) {
        next(err);
      }
    },

    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectConsumersParamsSchema.parse(req.params);
        const consumers = await consumersService.listProjectConsumers(userId, projectId);
        res.status(200).json({ consumers });
      } catch (err: unknown) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, consumerId } = consumerItemParamsSchema.parse(req.params);
        const consumer = await consumersService.getConsumerById(userId, projectId, consumerId);
        res.status(200).json({ consumer });
      } catch (err: unknown) {
        next(err);
      }
    },

    async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, consumerId } = consumerItemParamsSchema.parse(req.params);
        await consumersService.deleteConsumer(userId, projectId, consumerId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },

    async addDependency(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, consumerId } = consumerItemParamsSchema.parse(req.params);
        const input = addEndpointDependencySchema.parse(req.body);
        const dependency = await consumersService.addEndpointDependency(
          userId,
          projectId,
          consumerId,
          input
        );
        res.status(201).json({ dependency });
      } catch (err: unknown) {
        next(err);
      }
    },

    async removeDependency(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, consumerId, dependencyId } = consumerDependencyParamsSchema.parse(
          req.params
        );
        await consumersService.removeEndpointDependency(
          userId,
          projectId,
          consumerId,
          dependencyId
        );
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
