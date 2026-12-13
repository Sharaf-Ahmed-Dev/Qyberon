import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  apiEnvironmentParamsSchema,
  apiItemParamsSchema,
  createApiSchema,
  projectApisParamsSchema,
  updateApiSchema,
  upsertApiEnvironmentBodySchema,
} from './apis.schema';
import { ApisService } from './apis.service';

export interface ApisController {
  create(req: Request, res: Response, next: NextFunction): Promise<void>;
  list(req: Request, res: Response, next: NextFunction): Promise<void>;
  getById(req: Request, res: Response, next: NextFunction): Promise<void>;
  update(req: Request, res: Response, next: NextFunction): Promise<void>;
  remove(req: Request, res: Response, next: NextFunction): Promise<void>;
  upsertEnvironment(req: Request, res: Response, next: NextFunction): Promise<void>;
  removeEnvironment(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle HTTP requests for registered APIs and their DEV/STAGING/PROD environments.
export function createApisController(apisService: ApisService): ApisController {
  return {
    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectApisParamsSchema.parse(req.params);
        const input = createApiSchema.parse(req.body);
        const api = await apisService.createApi(userId, projectId, input);
        res.status(201).json({ api });
      } catch (err: unknown) {
        next(err);
      }
    },

    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectApisParamsSchema.parse(req.params);
        const apis = await apisService.listProjectApis(userId, projectId);
        res.status(200).json({ apis });
      } catch (err: unknown) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = apiItemParamsSchema.parse(req.params);
        const api = await apisService.getApiById(userId, projectId, apiId);
        res.status(200).json({ api });
      } catch (err: unknown) {
        next(err);
      }
    },

    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = apiItemParamsSchema.parse(req.params);
        const input = updateApiSchema.parse(req.body);
        const api = await apisService.updateApi(userId, projectId, apiId, input);
        res.status(200).json({ api });
      } catch (err: unknown) {
        next(err);
      }
    },

    async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = apiItemParamsSchema.parse(req.params);
        await apisService.deleteApi(userId, projectId, apiId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },

    async upsertEnvironment(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, environment } = apiEnvironmentParamsSchema.parse(req.params);
        const body = upsertApiEnvironmentBodySchema.parse(req.body);

        if (body.environment && body.environment !== environment) {
          throw new AppError(
            'Body environment does not match URL environment parameter',
            400,
            'VALIDATION_ERROR'
          );
        }

        const savedEnvironment = await apisService.upsertApiEnvironment(
          userId,
          projectId,
          apiId,
          environment,
          body.baseUrl
        );
        res.status(200).json({ environment: savedEnvironment });
      } catch (err: unknown) {
        next(err);
      }
    },

    async removeEnvironment(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId, environment } = apiEnvironmentParamsSchema.parse(req.params);
        await apisService.deleteApiEnvironment(userId, projectId, apiId, environment);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
