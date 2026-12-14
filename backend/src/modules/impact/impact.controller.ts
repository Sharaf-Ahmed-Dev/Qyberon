import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { comparisonItemParamsSchema } from '../changes/changes.schema';
import { ImpactService } from './impact.service';

export interface ImpactController {
  getComparisonImpact(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handles requests to check how API changes affect consumer services.
export function createImpactController(impactService: ImpactService): ImpactController {
  return {
    async getComparisonImpact(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, comparisonId } = comparisonItemParamsSchema.parse(req.params);
        const report = await impactService.analyzeComparisonImpact(
          userId,
          projectId,
          apiId,
          comparisonId
        );
        res.status(200).json(report);
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
