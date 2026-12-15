import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  cicdApiRunsParamsSchema,
  cicdKeyParamsSchema,
  cicdProjectParamsSchema,
  ciCheckBodySchema,
  createApiKeySchema,
} from './cicd.schema';
import { CicdService } from './cicd.service';

export interface CicdController {
  createApiKey(req: Request, res: Response, next: NextFunction): Promise<void>;
  listApiKeys(req: Request, res: Response, next: NextFunction): Promise<void>;
  revokeApiKey(req: Request, res: Response, next: NextFunction): Promise<void>;
  listCheckRuns(req: Request, res: Response, next: NextFunction): Promise<void>;
  runGateCheck(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

function extractRawApiKey(req: Request): string {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim().length > 0) {
    return headerKey.trim();
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && parts[1].trim().length > 0) {
      return parts[1].trim();
    }
  }

  throw new AppError('Missing CI/CD API key', 401, 'INVALID_API_KEY');
}

// Handle CI/CD API key requests and pull request compatibility checks.
export function createCicdController(cicdService: CicdService): CicdController {
  return {
    async createApiKey(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = cicdProjectParamsSchema.parse(req.params);
        const input = createApiKeySchema.parse(req.body);
        const result = await cicdService.createApiKey(userId, projectId, input);
        res.status(201).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },

    async listApiKeys(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = cicdProjectParamsSchema.parse(req.params);
        const apiKeys = await cicdService.listApiKeys(userId, projectId);
        res.status(200).json({ apiKeys });
      } catch (err: unknown) {
        next(err);
      }
    },

    async revokeApiKey(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, keyId } = cicdKeyParamsSchema.parse(req.params);
        await cicdService.revokeApiKey(userId, projectId, keyId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },

    async listCheckRuns(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId, apiId } = cicdApiRunsParamsSchema.parse(req.params);
        const runs = await cicdService.listCiCheckRuns(userId, projectId, apiId);
        res.status(200).json({ runs });
      } catch (err: unknown) {
        next(err);
      }
    },

    async runGateCheck(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const rawKey = extractRawApiKey(req);
        const input = ciCheckBodySchema.parse(req.body);
        const result = await cicdService.executeCiCheck(rawKey, input);
        const statusCode = result.decision === 'FAIL' ? 422 : 200;
        res.status(statusCode).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
