import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { CreateApiInput, EnvironmentName, UpdateApiInput } from './apis.schema';

export interface ApiEnvironmentRecord {
  id: string;
  apiServiceId: string;
  name: EnvironmentName;
  baseUrl: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApiServiceRecord {
  id: string;
  projectId: string;
  name: string;
  basePath: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  environments: ApiEnvironmentRecord[];
}

export interface ApisRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  findAllByProject(projectId: string): Promise<ApiServiceRecord[]>;
  findByIdAndProject(apiId: string, projectId: string): Promise<ApiServiceRecord | null>;
  findByNameAndProject(projectId: string, name: string): Promise<ApiServiceRecord | null>;
  create(data: {
    projectId: string;
    name: string;
    basePath: string;
    description: string | null;
  }): Promise<ApiServiceRecord>;
  update(
    apiId: string,
    data: { name?: string; basePath?: string; description?: string | null }
  ): Promise<ApiServiceRecord>;
  delete(apiId: string): Promise<void>;
  upsertEnvironment(data: {
    apiServiceId: string;
    name: EnvironmentName;
    baseUrl: string;
  }): Promise<ApiEnvironmentRecord>;
  findEnvironment(apiServiceId: string, name: EnvironmentName): Promise<ApiEnvironmentRecord | null>;
  deleteEnvironment(apiServiceId: string, name: EnvironmentName): Promise<void>;
}

export interface ApisService {
  createApi(userId: string, projectId: string, input: CreateApiInput): Promise<ApiServiceRecord>;
  listProjectApis(userId: string, projectId: string): Promise<ApiServiceRecord[]>;
  getApiById(userId: string, projectId: string, apiId: string): Promise<ApiServiceRecord>;
  updateApi(
    userId: string,
    projectId: string,
    apiId: string,
    input: UpdateApiInput
  ): Promise<ApiServiceRecord>;
  deleteApi(userId: string, projectId: string, apiId: string): Promise<void>;
  upsertApiEnvironment(
    userId: string,
    projectId: string,
    apiId: string,
    environment: EnvironmentName,
    baseUrl: string
  ): Promise<ApiEnvironmentRecord>;
  deleteApiEnvironment(
    userId: string,
    projectId: string,
    apiId: string,
    environment: EnvironmentName
  ): Promise<void>;
}

export interface ApisServiceDependencies {
  apisRepository?: ApisRepository;
}

// Create a Prisma-backed repository for APIs and their DEV/STAGING/PROD environments.
function createPrismaApisRepository(): ApisRepository {
  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      const project = await getPrismaClient().project.findFirst({
        where: { id: projectId, ownerId: userId },
        select: { id: true },
      });
      return project !== null;
    },

    async findAllByProject(projectId: string): Promise<ApiServiceRecord[]> {
      return getPrismaClient().apiService.findMany({
        where: { projectId },
        include: { environments: { orderBy: { name: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findByIdAndProject(apiId: string, projectId: string): Promise<ApiServiceRecord | null> {
      return getPrismaClient().apiService.findFirst({
        where: { id: apiId, projectId },
        include: { environments: { orderBy: { name: 'asc' } } },
      });
    },

    async findByNameAndProject(projectId: string, name: string): Promise<ApiServiceRecord | null> {
      return getPrismaClient().apiService.findFirst({
        where: { projectId, name },
        include: { environments: { orderBy: { name: 'asc' } } },
      });
    },

    async create(data): Promise<ApiServiceRecord> {
      return getPrismaClient().apiService.create({
        data,
        include: { environments: { orderBy: { name: 'asc' } } },
      });
    },

    async update(apiId: string, data): Promise<ApiServiceRecord> {
      return getPrismaClient().apiService.update({
        where: { id: apiId },
        data,
        include: { environments: { orderBy: { name: 'asc' } } },
      });
    },

    async delete(apiId: string): Promise<void> {
      await getPrismaClient().apiService.delete({
        where: { id: apiId },
      });
    },

    async upsertEnvironment(data): Promise<ApiEnvironmentRecord> {
      return getPrismaClient().apiEnvironment.upsert({
        where: {
          apiServiceId_name: {
            apiServiceId: data.apiServiceId,
            name: data.name,
          },
        },
        create: {
          apiServiceId: data.apiServiceId,
          name: data.name,
          baseUrl: data.baseUrl,
        },
        update: {
          baseUrl: data.baseUrl,
        },
      });
    },

    async findEnvironment(
      apiServiceId: string,
      name: EnvironmentName
    ): Promise<ApiEnvironmentRecord | null> {
      return getPrismaClient().apiEnvironment.findUnique({
        where: {
          apiServiceId_name: {
            apiServiceId,
            name,
          },
        },
      });
    },

    async deleteEnvironment(apiServiceId: string, name: EnvironmentName): Promise<void> {
      await getPrismaClient().apiEnvironment.delete({
        where: {
          apiServiceId_name: {
            apiServiceId,
            name,
          },
        },
      });
    },
  };
}

// Handle API operations, check project ownership, and prevent duplicate API names.
export function createApisService(dependencies: ApisServiceDependencies = {}): ApisService {
  const apisRepository = dependencies.apisRepository ?? createPrismaApisRepository();

  async function ensureProjectAccess(userId: string, projectId: string): Promise<void> {
    const hasAccess = await apisRepository.projectBelongsToUser(projectId, userId);
    if (!hasAccess) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }
  }

  async function ensureApiAccess(
    userId: string,
    projectId: string,
    apiId: string
  ): Promise<ApiServiceRecord> {
    await ensureProjectAccess(userId, projectId);

    const api = await apisRepository.findByIdAndProject(apiId, projectId);
    if (!api) {
      throw new AppError('API service not found', 404, 'API_NOT_FOUND');
    }
    return api;
  }

  return {
    async createApi(
      userId: string,
      projectId: string,
      input: CreateApiInput
    ): Promise<ApiServiceRecord> {
      await ensureProjectAccess(userId, projectId);

      const duplicate = await apisRepository.findByNameAndProject(projectId, input.name);
      if (duplicate) {
        throw new AppError(
          'An API with this name already exists in this project',
          409,
          'API_NAME_CONFLICT'
        );
      }

      try {
        return await apisRepository.create({
          projectId,
          name: input.name,
          basePath: input.basePath,
          description: input.description ?? null,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'An API with this name already exists in this project',
            409,
            'API_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listProjectApis(userId: string, projectId: string): Promise<ApiServiceRecord[]> {
      await ensureProjectAccess(userId, projectId);
      return apisRepository.findAllByProject(projectId);
    },

    async getApiById(
      userId: string,
      projectId: string,
      apiId: string
    ): Promise<ApiServiceRecord> {
      return ensureApiAccess(userId, projectId, apiId);
    },

    async updateApi(
      userId: string,
      projectId: string,
      apiId: string,
      input: UpdateApiInput
    ): Promise<ApiServiceRecord> {
      const existing = await ensureApiAccess(userId, projectId, apiId);

      if (input.name !== undefined && input.name !== existing.name) {
        const duplicate = await apisRepository.findByNameAndProject(projectId, input.name);
        if (duplicate) {
          throw new AppError(
            'An API with this name already exists in this project',
            409,
            'API_NAME_CONFLICT'
          );
        }
      }

      try {
        return await apisRepository.update(apiId, {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.basePath !== undefined ? { basePath: input.basePath } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'An API with this name already exists in this project',
            409,
            'API_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async deleteApi(userId: string, projectId: string, apiId: string): Promise<void> {
      await ensureApiAccess(userId, projectId, apiId);
      await apisRepository.delete(apiId);
    },

    async upsertApiEnvironment(
      userId: string,
      projectId: string,
      apiId: string,
      environment: EnvironmentName,
      baseUrl: string
    ): Promise<ApiEnvironmentRecord> {
      await ensureApiAccess(userId, projectId, apiId);
      return apisRepository.upsertEnvironment({
        apiServiceId: apiId,
        name: environment,
        baseUrl,
      });
    },

    async deleteApiEnvironment(
      userId: string,
      projectId: string,
      apiId: string,
      environment: EnvironmentName
    ): Promise<void> {
      await ensureApiAccess(userId, projectId, apiId);

      const existing = await apisRepository.findEnvironment(apiId, environment);
      if (!existing) {
        throw new AppError('API environment not found', 404, 'ENVIRONMENT_NOT_FOUND');
      }

      await apisRepository.deleteEnvironment(apiId, environment);
    },
  };
}
