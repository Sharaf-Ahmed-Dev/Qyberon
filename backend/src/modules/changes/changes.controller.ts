import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  changesApiParamsSchema,
  comparisonItemParamsSchema,
  runComparisonBodySchema,
  runComparisonQuerySchema,
} from './changes.schema';
import { ChangesService } from './changes.service';

export interface ChangesController {
  runComparison(req: Request, res: Response, next: NextFunction): Promise<void>;
  list(req: Request, res: Response, next: NextFunction): Promise<void>;
  getById(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle requests to compare API versions, either immediately or in the background using BullMQ, and view the comparison reports.
export function createChangesController(changesService: ChangesService): ChangesController {
  return {
    async runComparison(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = changesApiParamsSchema.parse(req.params);
        const query = runComparisonQuerySchema.parse(req.query);
        const { baseVersionId, targetVersionId, async: bodyAsync } = runComparisonBodySchema.parse(
          req.body
        );

        if (query.async || bodyAsync === true) {
          const queuedResult = await changesService.queueVersionComparison(
            userId,
            projectId,
            apiId,
            baseVersionId,
            targetVersionId
          );
          res.status(202).json(queuedResult);
          return;
        }

        const result = await changesService.runVersionComparison(
          userId,
          projectId,
          apiId,
          baseVersionId,
          targetVersionId
        );
        res.status(201).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },

    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = changesApiParamsSchema.parse(req.params);
        const comparisons = await changesService.listApiComparisons(userId, projectId, apiId);
        res.status(200).json({ comparisons });
      } catch (err: unknown) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, comparisonId } = comparisonItemParamsSchema.parse(req.params);
        const result = await changesService.getComparisonById(
          userId,
          projectId,
          apiId,
          comparisonId
        );
        res.status(200).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
