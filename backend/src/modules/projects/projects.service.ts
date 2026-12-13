import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { CreateProjectInput, UpdateProjectInput } from './projects.schema';

// Stores basic project information.
export interface ProjectRecord {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
}

// Defines the database operations for projects.
export interface ProjectRepository {
  create(data: { ownerId: string; name: string; description: string | null }): Promise<ProjectRecord>;
  findAllByOwner(ownerId: string): Promise<ProjectRecord[]>;
  findByIdAndOwner(projectId: string, ownerId: string): Promise<ProjectRecord | null>;
  findByNameAndOwner(ownerId: string, name: string): Promise<ProjectRecord | null>;
  update(
    projectId: string,
    data: { name?: string; description?: string | null }
  ): Promise<ProjectRecord>;
  delete(projectId: string): Promise<void>;
}

// Defines the main project actions.
export interface ProjectsService {
  createProject(userId: string, input: CreateProjectInput): Promise<ProjectRecord>;
  listUserProjects(userId: string): Promise<ProjectRecord[]>;
  getProjectById(userId: string, projectId: string): Promise<ProjectRecord>;
  updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput
  ): Promise<ProjectRecord>;
  deleteProject(userId: string, projectId: string): Promise<void>;
}

export interface ProjectsServiceDependencies {
  projectRepository?: ProjectRepository;
}

// Creates the repository to handle project database operations.
function createPrismaProjectRepository(): ProjectRepository {
  return {
    async create(data): Promise<ProjectRecord> {
      return getPrismaClient().project.create({ data });
    },
    async findAllByOwner(ownerId: string): Promise<ProjectRecord[]> {
      return getPrismaClient().project.findMany({
        where: { ownerId },
        orderBy: { createdAt: 'desc' },
      });
    },
    async findByIdAndOwner(projectId: string, ownerId: string): Promise<ProjectRecord | null> {
      return getPrismaClient().project.findFirst({
        where: { id: projectId, ownerId },
      });
    },
    async findByNameAndOwner(ownerId: string, name: string): Promise<ProjectRecord | null> {
      return getPrismaClient().project.findFirst({
        where: { ownerId, name },
      });
    },
    async update(projectId: string, data): Promise<ProjectRecord> {
      return getPrismaClient().project.update({
        where: { id: projectId },
        data,
      });
    },
    async delete(projectId: string): Promise<void> {
      await getPrismaClient().project.delete({
        where: { id: projectId },
      });
    },
  };
}

// Creates the service and handles project related business logic.
export function createProjectsService(
  dependencies: ProjectsServiceDependencies = {}
): ProjectsService {
  const projectRepository = dependencies.projectRepository ?? createPrismaProjectRepository();

  return {
    async createProject(userId: string, input: CreateProjectInput): Promise<ProjectRecord> {
      const duplicate = await projectRepository.findByNameAndOwner(userId, input.name);
      if (duplicate) {
        throw new AppError('A project with this name already exists', 409, 'PROJECT_NAME_CONFLICT');
      }

      try {
        return await projectRepository.create({
          ownerId: userId,
          name: input.name,
          description: input.description ?? null,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A project with this name already exists',
            409,
            'PROJECT_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listUserProjects(userId: string): Promise<ProjectRecord[]> {
      return projectRepository.findAllByOwner(userId);
    },

    async getProjectById(userId: string, projectId: string): Promise<ProjectRecord> {
      const project = await projectRepository.findByIdAndOwner(projectId, userId);
      if (!project) {
        // Returns 404 if the project does not exist or belongs to another user.
        throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
      }

      return project;
    },

    async updateProject(
      userId: string,
      projectId: string,
      input: UpdateProjectInput
    ): Promise<ProjectRecord> {
      const existing = await projectRepository.findByIdAndOwner(projectId, userId);
      if (!existing) {
        throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
      }

      if (input.name !== undefined && input.name !== existing.name) {
        const duplicate = await projectRepository.findByNameAndOwner(userId, input.name);
        if (duplicate) {
          throw new AppError(
            'A project with this name already exists',
            409,
            'PROJECT_NAME_CONFLICT'
          );
        }
      }

      try {
        return await projectRepository.update(projectId, {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A project with this name already exists',
            409,
            'PROJECT_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async deleteProject(userId: string, projectId: string): Promise<void> {
      const existing = await projectRepository.findByIdAndOwner(projectId, userId);
      if (!existing) {
        throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
      }

      await projectRepository.delete(projectId);
    },
  };
}
