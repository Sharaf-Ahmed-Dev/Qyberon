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

