import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  createProjectSchema,
  projectParamsSchema,
  updateProjectSchema,
} from './projects.schema';
import { ProjectsService } from './projects.service';

export interface ProjectsController {
  create(req: Request, res: Response, next: NextFunction): Promise<void>;
  list(req: Request, res: Response, next: NextFunction): Promise<void>;
  getById(req: Request, res: Response, next: NextFunction): Promise<void>;
  update(req: Request, res: Response, next: NextFunction): Promise<void>;
  remove(req: Request, res: Response, next: NextFunction): Promise<void>;
}

function getAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }
  return req.user.id;
}

// Handle project requests and send any errors to the error handler.
export function createProjectsController(projectsService: ProjectsService): ProjectsController {
  return {
    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const input = createProjectSchema.parse(req.body);
        const project = await projectsService.createProject(userId, input);
        res.status(201).json({ project });
      } catch (err: unknown) {
        next(err);
      }
    },

    async list(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const projects = await projectsService.listUserProjects(userId);
        res.status(200).json({ projects });
      } catch (err: unknown) {
        next(err);
      }
    },

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectParamsSchema.parse(req.params);
        const project = await projectsService.getProjectById(userId, projectId);
        res.status(200).json({ project });
      } catch (err: unknown) {
        next(err);
      }
    },

    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectParamsSchema.parse(req.params);
        const input = updateProjectSchema.parse(req.body);
        const project = await projectsService.updateProject(userId, projectId, input);
        res.status(200).json({ project });
      } catch (err: unknown) {
        next(err);
      }
    },

    async remove(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const userId = getAuthenticatedUserId(req);
        const { projectId } = projectParamsSchema.parse(req.params);
        await projectsService.deleteProject(userId, projectId);
        res.status(204).send();
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
