import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  compareVersionsQuerySchema,
  versionItemParamsSchema,
  versionsApiParamsSchema,
} from './versions.schema';
import { VersionsService } from './versions.service';

export interface VersionsController {
  list(req: Request, res: Response, next: NextFunction): Promise<void>;
  compare(req: Request, res: Response, next: NextFunction): Promise<void>;
  getById(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle requests to view API versions and compare two versions.
export function createVersionsController(versionsService: VersionsService): VersionsController {
  return {
    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = versionsApiParamsSchema.parse(req.params);
        const versions = await versionsService.listApiVersions(userId, projectId, apiId);
        res.status(200).json({ versions });
      } catch (err: unknown) {
        next(err);
      }
    },

    async compare(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = versionsApiParamsSchema.parse(req.params);
        const { baseVersionId, targetVersionId } = compareVersionsQuerySchema.parse(req.query);
        const pair = await versionsService.getVersionComparisonPair(
          userId,
          projectId,
          apiId,
          baseVersionId,
          targetVersionId
        );
        res.status(200).json(pair);
      } catch (err: unknown) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, versionId } = versionItemParamsSchema.parse(req.params);
        const version = await versionsService.getApiVersionById(
          userId,
          projectId,
          apiId,
          versionId
        );
        res.status(200).json({ version });
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
