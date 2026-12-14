import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  specificationParamsSchema,
  uploadSpecificationSchema,
} from './specifications.schema';
import { SpecificationsService } from './specifications.service';

export interface SpecificationsController {
  upload(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle API specification uploads and send errors to the error handler.
export function createSpecificationsController(
  specificationsService: SpecificationsService
): SpecificationsController {
  return {
    async upload(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = specificationParamsSchema.parse(req.params);
        const input = uploadSpecificationSchema.parse(req.body);
        const result = await specificationsService.uploadSpecification(
          userId,
          projectId,
          apiId,
          input
        );
        res.status(201).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
