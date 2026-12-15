import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  compatibilityApiParamsSchema,
  compatibilityRunParamsSchema,
  compatibilitySuiteParamsSchema,
  createCompatibilitySuiteSchema,
  runCompatibilityQuerySchema,
  runCompatibilitySchema,
} from './compatibility.schema';
import { CompatibilityService } from './compatibility.service';

export interface CompatibilityController {
  createSuite(req: Request, res: Response, next: NextFunction): Promise<void>;
  listSuites(req: Request, res: Response, next: NextFunction): Promise<void>;
  getSuiteById(req: Request, res: Response, next: NextFunction): Promise<void>;
  deleteSuite(req: Request, res: Response, next: NextFunction): Promise<void>;
  runCheck(req: Request, res: Response, next: NextFunction): Promise<void>;
  listRuns(req: Request, res: Response, next: NextFunction): Promise<void>;
  getRunById(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle HTTP requests to manage compatibility suites and run tests.
export function createCompatibilityController(
  compatibilityService: CompatibilityService
): CompatibilityController {
  return {
    async createSuite(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = compatibilityApiParamsSchema.parse(req.params);
        const input = createCompatibilitySuiteSchema.parse(req.body);
        const suite = await compatibilityService.createSuite(userId, projectId, apiId, input);
        res.status(201).json({ suite });
      } catch (err: unknown) {
        next(err);
      }
    },

    async listSuites(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = compatibilityApiParamsSchema.parse(req.params);
        const suites = await compatibilityService.listApiSuites(userId, projectId, apiId);
        res.status(200).json({ suites });
      } catch (err: unknown) {
        next(err);
      }
    },

    async getSuiteById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, suiteId } = compatibilitySuiteParamsSchema.parse(req.params);
        const suite = await compatibilityService.getSuiteById(userId, projectId, apiId, suiteId);
        res.status(200).json({ suite });
      } catch (err: unknown) {
        next(err);
      }
    },

    async deleteSuite(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, suiteId } = compatibilitySuiteParamsSchema.parse(req.params);
        await compatibilityService.deleteSuite(userId, projectId, apiId, suiteId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },

    async runCheck(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, suiteId } = compatibilitySuiteParamsSchema.parse(req.params);
        const query = runCompatibilityQuerySchema.parse(req.query);
        const input = runCompatibilitySchema.parse(req.body);

        if (query.async || input.async === true) {
          const queuedResult = await compatibilityService.queueCompatibilityCheck(
            userId,
            projectId,
            apiId,
            suiteId,
            input
          );
          res.status(202).json(queuedResult);
          return;
        }

        const run = await compatibilityService.runCompatibilityCheck(
          userId,
          projectId,
          apiId,
          suiteId,
          input
        );
        res.status(201).json({ run });
      } catch (err: unknown) {
        next(err);
      }
    },

    async listRuns(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, suiteId } = compatibilitySuiteParamsSchema.parse(req.params);
        const runs = await compatibilityService.listSuiteRuns(userId, projectId, apiId, suiteId);
        res.status(200).json({ runs });
      } catch (err: unknown) {
        next(err);
      }
    },

    async getRunById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, suiteId, runId } = compatibilityRunParamsSchema.parse(
          req.params
        );
        const run = await compatibilityService.getRunById(
          userId,
          projectId,
          apiId,
          suiteId,
          runId
        );
        res.status(200).json({ run });
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
