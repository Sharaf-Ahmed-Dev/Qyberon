import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  createMonitorTargetSchema,
  monitoringApiParamsSchema,
  monitoringTargetParamsSchema,
} from './monitoring.schema';
import { MonitoringService } from './monitoring.service';

export interface MonitoringController {
  createMonitor(req: Request, res: Response, next: NextFunction): Promise<void>;
  listMonitors(req: Request, res: Response, next: NextFunction): Promise<void>;
  deleteMonitor(req: Request, res: Response, next: NextFunction): Promise<void>;
  runCheck(req: Request, res: Response, next: NextFunction): Promise<void>;
  listResults(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle requests for API health monitors and their results.
export function createMonitoringController(
  monitoringService: MonitoringService
): MonitoringController {
  return {
    async createMonitor(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = monitoringApiParamsSchema.parse(req.params);
        const input = createMonitorTargetSchema.parse(req.body);
        const monitor = await monitoringService.createMonitor(userId, projectId, apiId, input);
        res.status(201).json({ monitor });
      } catch (err: unknown) {
        next(err);
      }
    },

    async listMonitors(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = monitoringApiParamsSchema.parse(req.params);
        const monitors = await monitoringService.listMonitors(userId, projectId, apiId);
        res.status(200).json({ monitors });
      } catch (err: unknown) {
        next(err);
      }
    },

    async deleteMonitor(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, monitorId } = monitoringTargetParamsSchema.parse(req.params);
        await monitoringService.deleteMonitor(userId, projectId, apiId, monitorId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },

    async runCheck(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, monitorId } = monitoringTargetParamsSchema.parse(req.params);
        const result = await monitoringService.runMonitorCheck(
          userId,
          projectId,
          apiId,
          monitorId
        );
        res.status(201).json({ result });
      } catch (err: unknown) {
        next(err);
      }
    },

    async listResults(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, monitorId } = monitoringTargetParamsSchema.parse(req.params);
        const results = await monitoringService.listCheckResults(
          userId,
          projectId,
          apiId,
          monitorId
        );
        res.status(200).json({ results });
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
