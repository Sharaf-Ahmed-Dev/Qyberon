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