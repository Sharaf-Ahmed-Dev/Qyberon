import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  OpenApiMetadata,
  parseAndValidateOpenApiSpec,
  SpecFormatName,
} from './specifications.parser';
import { UploadSpecificationInput } from './specifications.schema';

export interface ApiVersionRecord {
  id: string;
  apiServiceId: string;
  versionTag: string;
  specFormat: SpecFormatName;
  rawSpecContent: string;
  specHash: string;
  createdAt: Date;
}

export interface UploadSpecificationResult {
  version: ApiVersionRecord;
  metadata: OpenApiMetadata;
}

export interface SpecificationsRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findVersionByTag(apiServiceId: string, versionTag: string): Promise<ApiVersionRecord | null>;
  createVersion(data: {
    apiServiceId: string;
    versionTag: string;
    specFormat: SpecFormatName;
    rawSpecContent: string;
    specHash: string;
  }): Promise<ApiVersionRecord>;
}

export interface SpecificationsService {
  uploadSpecification(
    userId: string,
    projectId: string,
    apiId: string,
    input: UploadSpecificationInput
  ): Promise<UploadSpecificationResult>;
}

export interface SpecificationsServiceDependencies {
  specificationsRepository?: SpecificationsRepository;
}

// Create a repository using Prisma to check ownership and save OpenAPI versions.
function createPrismaSpecificationsRepository(): SpecificationsRepository {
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

    async findVersionByTag(
      apiServiceId: string,
      versionTag: string
    ): Promise<ApiVersionRecord | null> {
      return getPrismaClient().apiVersion.findUnique({
        where: {
          apiServiceId_versionTag: {
            apiServiceId,
            versionTag,
          },
        },
      });
    },

    async createVersion(data): Promise<ApiVersionRecord> {
      return getPrismaClient().apiVersion.create({ data });
    },
  };
}

// Create the specifications service to check and save uploaded OpenAPI specifications.
export function createSpecificationsService(
  dependencies: SpecificationsServiceDependencies = {}
): SpecificationsService {
  const repository =
    dependencies.specificationsRepository ?? createPrismaSpecificationsRepository();

  return {
    async uploadSpecification(
      userId: string,
      projectId: string,
      apiId: string,
      input: UploadSpecificationInput
    ): Promise<UploadSpecificationResult> {
      const hasProjectAccess = await repository.projectBelongsToUser(projectId, userId);
      if (!hasProjectAccess) {
        throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
      }

      const apiExistsInProject = await repository.apiBelongsToProject(apiId, projectId);
      if (!apiExistsInProject) {
        throw new AppError('API service not found', 404, 'API_NOT_FOUND');
      }

      const { specHash, metadata } = parseAndValidateOpenApiSpec(
        input.rawSpecContent,
        input.specFormat
      );

      const existingVersion = await repository.findVersionByTag(apiId, input.versionTag);
      if (existingVersion) {
        throw new AppError(
          'A specification with this version tag already exists for this API',
          409,
          'VERSION_TAG_CONFLICT'
        );
      }

      let version: ApiVersionRecord;
      try {
        version = await repository.createVersion({
          apiServiceId: apiId,
          versionTag: input.versionTag,
          specFormat: input.specFormat,
          rawSpecContent: input.rawSpecContent,
          specHash,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A specification with this version tag already exists for this API',
            409,
            'VERSION_TAG_CONFLICT'
          );
        }
        throw err;
      }

      return { version, metadata };
    },
  };
}
