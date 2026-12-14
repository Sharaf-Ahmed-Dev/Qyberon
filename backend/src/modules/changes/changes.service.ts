import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { ApiVersionRecord } from '../specifications/specifications.service';
import {
  createCliOasdiffRunner,
  FindingSeverityName,
  OasdiffRunner,
  RawOasdiffFinding,
} from './oasdiff.runner';

export type DiffStatusName = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface DiffSummary {
  totalChanges: number;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  hasBreakingChanges: boolean;
}

export interface DiffComparisonRecord {
  id: string;
  apiServiceId: string;
  baseVersionId: string;
  targetVersionId: string;
  status: DiffStatusName;
  summaryJson: Prisma.JsonValue | DiffSummary | null;
  createdAt: Date;
}

export interface ImpactFindingRecord {
  id: string;
  comparisonId: string;
  severity: FindingSeverityName;
  changeType: string;
  endpointPath: string;
  httpMethod: string;
  description: string;
  createdAt: Date;
}

export interface ComparisonResult {
  comparison: DiffComparisonRecord;
  findings: ImpactFindingRecord[];
}

export interface NewImpactFindingInput {
  severity: FindingSeverityName;
  changeType: string;
  endpointPath: string;
  httpMethod: string;
  description: string;
}

export interface ChangesRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findVersionByIdAndApi(versionId: string, apiServiceId: string): Promise<ApiVersionRecord | null>;
  saveCompletedComparison(data: {
    apiServiceId: string;
    baseVersionId: string;
    targetVersionId: string;
    summary: DiffSummary;
    findings: NewImpactFindingInput[];
  }): Promise<ComparisonResult>;
  findAllComparisonsByApi(apiServiceId: string): Promise<DiffComparisonRecord[]>;
  findComparisonByIdAndApi(
    comparisonId: string,
    apiServiceId: string
  ): Promise<ComparisonResult | null>;
}

export interface ChangesService {
  runVersionComparison(
    userId: string,
    projectId: string,
    apiId: string,
    baseVersionId: string,
    targetVersionId: string
  ): Promise<ComparisonResult>;
  listApiComparisons(
    userId: string,
    projectId: string,
    apiId: string
  ): Promise<DiffComparisonRecord[]>;
  getComparisonById(
    userId: string,
    projectId: string,
    apiId: string,
    comparisonId: string
  ): Promise<ComparisonResult>;
}

export interface ChangesServiceDependencies {
  changesRepository?: ChangesRepository;
  oasdiffRunner?: OasdiffRunner;
}

function buildDiffSummary(findings: RawOasdiffFinding[]): DiffSummary {
  let breakingCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const finding of findings) {
    if (finding.severity === 'BREAKING') {
      breakingCount += 1;
    } else if (finding.severity === 'WARNING') {
      warningCount += 1;
    } else {
      infoCount += 1;
    }
  }

  return {
    totalChanges: findings.length,
    breakingCount,
    warningCount,
    infoCount,
    hasBreakingChanges: breakingCount > 0,
  };
}

// Create a repository using Prisma to check ownership and save comparison results and findings.
function createPrismaChangesRepository(): ChangesRepository {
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

    async findVersionByIdAndApi(
      versionId: string,
      apiServiceId: string
    ): Promise<ApiVersionRecord | null> {
      return getPrismaClient().apiVersion.findFirst({
        where: { id: versionId, apiServiceId },
      });
    },

    async saveCompletedComparison(data): Promise<ComparisonResult> {
      const created = await getPrismaClient().diffComparison.create({
        data: {
          apiServiceId: data.apiServiceId,
          baseVersionId: data.baseVersionId,
          targetVersionId: data.targetVersionId,
          status: 'COMPLETED',
          summaryJson: {
            totalChanges: data.summary.totalChanges,
            breakingCount: data.summary.breakingCount,
            warningCount: data.summary.warningCount,
            infoCount: data.summary.infoCount,
            hasBreakingChanges: data.summary.hasBreakingChanges,
          },
          findings: {
            create: data.findings,
          },
        },
        include: {
          findings: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      const { findings, ...comparison } = created;
      return { comparison, findings };
    },

    async findAllComparisonsByApi(apiServiceId: string): Promise<DiffComparisonRecord[]> {
      return getPrismaClient().diffComparison.findMany({
        where: { apiServiceId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findComparisonByIdAndApi(
      comparisonId: string,
      apiServiceId: string
    ): Promise<ComparisonResult | null> {
      const found = await getPrismaClient().diffComparison.findFirst({
        where: { id: comparisonId, apiServiceId },
        include: {
          findings: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      if (!found) {
        return null;
      }

      const { findings, ...comparison } = found;
      return { comparison, findings };
    },
  };
}

// Create the changes service to compare API versions and view saved comparison reports.
export function createChangesService(
  dependencies: ChangesServiceDependencies = {}
): ChangesService {
  const repository = dependencies.changesRepository ?? createPrismaChangesRepository();
  const oasdiffRunner = dependencies.oasdiffRunner ?? createCliOasdiffRunner();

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
    async runVersionComparison(
      userId: string,
      projectId: string,
      apiId: string,
      baseVersionId: string,
      targetVersionId: string
    ): Promise<ComparisonResult> {
      if (baseVersionId === targetVersionId) {
        throw new AppError(
          'baseVersionId and targetVersionId must be different versions',
          400,
          'SAME_VERSION_COMPARISON'
        );
      }

      await ensureApiAccess(userId, projectId, apiId);

      const [baseVersion, targetVersion] = await Promise.all([
        repository.findVersionByIdAndApi(baseVersionId, apiId),
        repository.findVersionByIdAndApi(targetVersionId, apiId),
      ]);

      if (!baseVersion) {
        throw new AppError('Base API version not found', 404, 'VERSION_NOT_FOUND');
      }

      if (!targetVersion) {
        throw new AppError('Target API version not found', 404, 'VERSION_NOT_FOUND');
      }

      const rawFindings = await oasdiffRunner.runDiff(
        baseVersion.rawSpecContent,
        targetVersion.rawSpecContent,
        {
          baseFormat: baseVersion.specFormat,
          targetFormat: targetVersion.specFormat,
        }
      );

      const summary = buildDiffSummary(rawFindings);
      const findingsToPersist: NewImpactFindingInput[] = rawFindings.map((finding) => ({
        severity: finding.severity,
        changeType: finding.changeType,
        endpointPath: finding.endpointPath,
        httpMethod: finding.httpMethod,
        description: finding.description,
      }));

      return repository.saveCompletedComparison({
        apiServiceId: apiId,
        baseVersionId,
        targetVersionId,
        summary,
        findings: findingsToPersist,
      });
    },

    async listApiComparisons(
      userId: string,
      projectId: string,
      apiId: string
    ): Promise<DiffComparisonRecord[]> {
      await ensureApiAccess(userId, projectId, apiId);

      const records = await repository.findAllComparisonsByApi(apiId);
      return [...records].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },

    async getComparisonById(
      userId: string,
      projectId: string,
      apiId: string,
      comparisonId: string
    ): Promise<ComparisonResult> {
      await ensureApiAccess(userId, projectId, apiId);

      const result = await repository.findComparisonByIdAndApi(comparisonId, apiId);
      if (!result) {
        throw new AppError('Diff comparison not found', 404, 'COMPARISON_NOT_FOUND');
      }

      return result;
    },
  };
}
