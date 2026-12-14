import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { AddEndpointDependencyInput, CreateConsumerInput } from './consumers.schema';

export interface EndpointDependencyRecord {
  id: string;
  consumerServiceId: string;
  apiServiceId: string;
  httpMethod: string;
  endpointPath: string;
  notes: string | null;
  createdAt: Date;
}

export interface ConsumerServiceRecord {
  id: string;
  projectId: string;
  name: string;
  ownerTeam: string;
  contactEmail: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConsumerWithDependencies extends ConsumerServiceRecord {
  dependencies: EndpointDependencyRecord[];
}

export interface ConsumersRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findConsumerByNameAndProject(
    projectId: string,
    name: string
  ): Promise<ConsumerServiceRecord | null>;
  createConsumer(data: {
    projectId: string;
    name: string;
    ownerTeam: string;
    contactEmail: string;
    description: string | null;
  }): Promise<ConsumerWithDependencies>;
  findAllConsumersByProject(projectId: string): Promise<ConsumerWithDependencies[]>;
  findConsumerByIdAndProject(
    consumerId: string,
    projectId: string
  ): Promise<ConsumerWithDependencies | null>;
  deleteConsumer(consumerId: string): Promise<void>;
  findDependencyDuplicate(
    consumerServiceId: string,
    apiServiceId: string,
    httpMethod: string,
    endpointPath: string
  ): Promise<EndpointDependencyRecord | null>;
  createDependency(data: {
    consumerServiceId: string;
    apiServiceId: string;
    httpMethod: string;
    endpointPath: string;
    notes: string | null;
  }): Promise<EndpointDependencyRecord>;
  findDependencyByIdAndConsumer(
    dependencyId: string,
    consumerServiceId: string
  ): Promise<EndpointDependencyRecord | null>;
  deleteDependency(dependencyId: string): Promise<void>;
}

export interface ConsumersService {
  createConsumer(
    userId: string,
    projectId: string,
    input: CreateConsumerInput
  ): Promise<ConsumerWithDependencies>;
  listProjectConsumers(
    userId: string,
    projectId: string
  ): Promise<ConsumerWithDependencies[]>;
  getConsumerById(
    userId: string,
    projectId: string,
    consumerId: string
  ): Promise<ConsumerWithDependencies>;
  deleteConsumer(userId: string, projectId: string, consumerId: string): Promise<void>;
  addEndpointDependency(
    userId: string,
    projectId: string,
    consumerId: string,
    input: AddEndpointDependencyInput
  ): Promise<EndpointDependencyRecord>;
  removeEndpointDependency(
    userId: string,
    projectId: string,
    consumerId: string,
    dependencyId: string
  ): Promise<void>;
}

export interface ConsumersServiceDependencies {
  consumersRepository?: ConsumersRepository;
}

// Creates the database repository for consumers and their API endpoint links.
function createPrismaConsumersRepository(): ConsumersRepository {
  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      const project = await getPrismaClient().project.findFirst({
        where: { id: projectId, ownerId: userId },
        select: { id: true },
      });
      return project !== null;
    },

    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      const api = await getPrismaClient().apiService.findFirst({
        where: { id: apiId, projectId },
        select: { id: true },
      });
      return api !== null;
    },

    async findConsumerByNameAndProject(
      projectId: string,
      name: string
    ): Promise<ConsumerServiceRecord | null> {
      return getPrismaClient().consumerService.findFirst({
        where: { projectId, name },
      });
    },

    async createConsumer(data): Promise<ConsumerWithDependencies> {
      return getPrismaClient().consumerService.create({
        data,
        include: {
          dependencies: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });
    },

    async findAllConsumersByProject(projectId: string): Promise<ConsumerWithDependencies[]> {
      return getPrismaClient().consumerService.findMany({
        where: { projectId },
        include: {
          dependencies: {
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findConsumerByIdAndProject(
      consumerId: string,
      projectId: string
    ): Promise<ConsumerWithDependencies | null> {
      return getPrismaClient().consumerService.findFirst({
        where: { id: consumerId, projectId },
        include: {
          dependencies: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });
    },

    async deleteConsumer(consumerId: string): Promise<void> {
      await getPrismaClient().consumerService.delete({
        where: { id: consumerId },
      });
    },

    async findDependencyDuplicate(
      consumerServiceId: string,
      apiServiceId: string,
      httpMethod: string,
      endpointPath: string
    ): Promise<EndpointDependencyRecord | null> {
      return getPrismaClient().endpointDependency.findUnique({
        where: {
          consumerServiceId_apiServiceId_httpMethod_endpointPath: {
            consumerServiceId,
            apiServiceId,
            httpMethod,
            endpointPath,
          },
        },
      });
    },

    async createDependency(data): Promise<EndpointDependencyRecord> {
      return getPrismaClient().endpointDependency.create({ data });
    },

    async findDependencyByIdAndConsumer(
      dependencyId: string,
      consumerServiceId: string
    ): Promise<EndpointDependencyRecord | null> {
      return getPrismaClient().endpointDependency.findFirst({
        where: { id: dependencyId, consumerServiceId },
      });
    },

    async deleteDependency(dependencyId: string): Promise<void> {
      await getPrismaClient().endpointDependency.delete({
        where: { id: dependencyId },
      });
    },
  };
}

// Creates the consumer service with project access checks and duplicate checks.
export function createConsumersService(
  dependencies: ConsumersServiceDependencies = {}
): ConsumersService {
  const repository = dependencies.consumersRepository ?? createPrismaConsumersRepository();

  async function ensureProjectAccess(userId: string, projectId: string): Promise<void> {
    const hasAccess = await repository.projectBelongsToUser(projectId, userId);
    if (!hasAccess) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }
  }

  async function ensureConsumerAccess(
    userId: string,
    projectId: string,
    consumerId: string
  ): Promise<ConsumerWithDependencies> {
    await ensureProjectAccess(userId, projectId);

    const consumer = await repository.findConsumerByIdAndProject(consumerId, projectId);
    if (!consumer) {
      throw new AppError('Consumer service not found', 404, 'CONSUMER_NOT_FOUND');
    }
    return consumer;
  }

  return {
    async createConsumer(
      userId: string,
      projectId: string,
      input: CreateConsumerInput
    ): Promise<ConsumerWithDependencies> {
      await ensureProjectAccess(userId, projectId);

      const duplicate = await repository.findConsumerByNameAndProject(projectId, input.name);
      if (duplicate) {
        throw new AppError(
          'A consumer with this name already exists in this project',
          409,
          'CONSUMER_NAME_CONFLICT'
        );
      }

      try {
        return await repository.createConsumer({
          projectId,
          name: input.name,
          ownerTeam: input.ownerTeam,
          contactEmail: input.contactEmail,
          description: input.description ?? null,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A consumer with this name already exists in this project',
            409,
            'CONSUMER_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listProjectConsumers(
      userId: string,
      projectId: string
    ): Promise<ConsumerWithDependencies[]> {
      await ensureProjectAccess(userId, projectId);
      return repository.findAllConsumersByProject(projectId);
    },

    async getConsumerById(
      userId: string,
      projectId: string,
      consumerId: string
    ): Promise<ConsumerWithDependencies> {
      return ensureConsumerAccess(userId, projectId, consumerId);
    },

    async deleteConsumer(userId: string, projectId: string, consumerId: string): Promise<void> {
      await ensureConsumerAccess(userId, projectId, consumerId);
      await repository.deleteConsumer(consumerId);
    },

    async addEndpointDependency(
      userId: string,
      projectId: string,
      consumerId: string,
      input: AddEndpointDependencyInput
    ): Promise<EndpointDependencyRecord> {
      await ensureConsumerAccess(userId, projectId, consumerId);

      const apiInProject = await repository.apiBelongsToProject(input.apiServiceId, projectId);
      if (!apiInProject) {
        throw new AppError('API service not found', 404, 'API_NOT_FOUND');
      }

      const duplicate = await repository.findDependencyDuplicate(
        consumerId,
        input.apiServiceId,
        input.httpMethod,
        input.endpointPath
      );
      if (duplicate) {
        throw new AppError(
          'This endpoint dependency is already mapped for this consumer',
          409,
          'DEPENDENCY_CONFLICT'
        );
      }

      try {
        return await repository.createDependency({
          consumerServiceId: consumerId,
          apiServiceId: input.apiServiceId,
          httpMethod: input.httpMethod,
          endpointPath: input.endpointPath,
          notes: input.notes ?? null,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'This endpoint dependency is already mapped for this consumer',
            409,
            'DEPENDENCY_CONFLICT'
          );
        }
        throw err;
      }
    },

    async removeEndpointDependency(
      userId: string,
      projectId: string,
      consumerId: string,
      dependencyId: string
    ): Promise<void> {
      await ensureConsumerAccess(userId, projectId, consumerId);

      const existing = await repository.findDependencyByIdAndConsumer(dependencyId, consumerId);
      if (!existing) {
        throw new AppError('Endpoint dependency not found', 404, 'DEPENDENCY_NOT_FOUND');
      }

      await repository.deleteDependency(dependencyId);
    },
  };
}
