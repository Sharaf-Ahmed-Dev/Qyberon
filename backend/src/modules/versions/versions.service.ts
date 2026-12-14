import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  OpenApiMetadata,
  parseAndValidateOpenApiSpec,
  SpecFormatName,
} from '../specifications/specifications.parser';
import { ApiVersionRecord } from '../specifications/specifications.service';

// Basic version details returned when listing versions (without the original specification content).
export interface ApiVersionListItem {
  id: string;
  apiServiceId: string;
  versionTag: string;
  specFormat: SpecFormatName;
  specHash: string;
  createdAt: Date;
  metadata: OpenApiMetadata;
}

// Full version details returned when viewing one version or comparing two versions.
export interface ApiVersionDetail {
  id: string;
  apiServiceId: string;
  versionTag: string;
  specFormat: SpecFormatName;
  rawSpecContent: string;
  specHash: string;
  createdAt: Date;
  metadata: OpenApiMetadata;
}

export interface VersionComparisonPair {
  baseVersion: ApiVersionDetail;
  targetVersion: ApiVersionDetail;
}

export interface VersionsRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findAllByApi(apiServiceId: string): Promise<ApiVersionRecord[]>;
  findByIdAndApi(versionId: string, apiServiceId: string): Promise<ApiVersionRecord | null>;
}

export interface VersionsService {
  listApiVersions(
    userId: string,
    projectId: string,
    apiId: string
  ): Promise<ApiVersionListItem[]>;
  getApiVersionById(
    userId: string,
    projectId: string,
    apiId: string,
    versionId: string
  ): Promise<ApiVersionDetail>;
  getVersionComparisonPair(
    userId: string,
    projectId: string,
    apiId: string,
    baseVersionId: string,
    targetVersionId: string
  ): Promise<VersionComparisonPair>;
}

export interface VersionsServiceDependencies {
  versionsRepository?: VersionsRepository;
}

function buildVersionListItem(record: ApiVersionRecord): ApiVersionListItem {
  const { metadata } = parseAndValidateOpenApiSpec(record.rawSpecContent, record.specFormat);
  return {
    id: record.id,
    apiServiceId: record.apiServiceId,
    versionTag: record.versionTag,
    specFormat: record.specFormat,
    specHash: record.specHash,
    createdAt: record.createdAt,
    metadata,
  };
}

function buildVersionDetail(record: ApiVersionRecord): ApiVersionDetail {
  const { metadata } = parseAndValidateOpenApiSpec(record.rawSpecContent, record.specFormat);
  return {
    id: record.id,
    apiServiceId: record.apiServiceId,
    versionTag: record.versionTag,
    specFormat: record.specFormat,
    rawSpecContent: record.rawSpecContent,
    specHash: record.specHash,
    createdAt: record.createdAt,
    metadata,
  };
}

// Create a repository using Prisma to read saved OpenAPI versions.
function createPrismaVersionsRepository(): VersionsRepository {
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

    async findAllByApi(apiServiceId: string): Promise<ApiVersionRecord[]> {
      return getPrismaClient().apiVersion.findMany({
        where: { apiServiceId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findByIdAndApi(
      versionId: string,
      apiServiceId: string
    ): Promise<ApiVersionRecord | null> {
      return getPrismaClient().apiVersion.findFirst({
        where: { id: versionId, apiServiceId },
      });
    },
  };
}

// Create the versions service to check project and API ownership and find saved versions.
export function createVersionsService(
  dependencies: VersionsServiceDependencies = {}
): VersionsService {
  const repository = dependencies.versionsRepository ?? createPrismaVersionsRepository();

  async function ensureApiAccess(userId: string, projectId: string, apiId: string): Promise<void> {
    const hasProjectAccess = await repository.projectBelongsToUser(projectId, userId);
    if (!hasProjectAccess) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }

    const apiExistsInProject = await repository.apiBelongsToProject(apiId, projectId);
    if (!apiExistsInProject) {
      throw new AppError('API service not found', 404, 'API_NOT_FOUND');
    }
  }

  return {
    async listApiVersions(
      userId: string,
      projectId: string,
      apiId: string
    ): Promise<ApiVersionListItem[]> {
      await ensureApiAccess(userId, projectId, apiId);

      const records = await repository.findAllByApi(apiId);
      const sorted = [...records].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
      );
      return sorted.map(buildVersionListItem);
    },

    async getApiVersionById(
      userId: string,
      projectId: string,
      apiId: string,
      versionId: string
    ): Promise<ApiVersionDetail> {
      await ensureApiAccess(userId, projectId, apiId);

      const record = await repository.findByIdAndApi(versionId, apiId);
      if (!record) {
        throw new AppError('API version not found', 404, 'VERSION_NOT_FOUND');
      }

      return buildVersionDetail(record);
    },

    async getVersionComparisonPair(
      userId: string,
      projectId: string,
      apiId: string,
      baseVersionId: string,
      targetVersionId: string
    ): Promise<VersionComparisonPair> {
      if (baseVersionId === targetVersionId) {
        throw new AppError(
          'baseVersionId and targetVersionId must be different versions',
          400,
          'SAME_VERSION_COMPARISON'
        );
      }

      await ensureApiAccess(userId, projectId, apiId);

      const [baseRecord, targetRecord] = await Promise.all([
        repository.findByIdAndApi(baseVersionId, apiId),
        repository.findByIdAndApi(targetVersionId, apiId),
      ]);

      if (!baseRecord) {
        throw new AppError('Base API version not found', 404, 'VERSION_NOT_FOUND');
      }

      if (!targetRecord) {
        throw new AppError('Target API version not found', 404, 'VERSION_NOT_FOUND');
      }

      return {
        baseVersion: buildVersionDetail(baseRecord),
        targetVersion: buildVersionDetail(targetRecord),
      };
    },
  };
}
