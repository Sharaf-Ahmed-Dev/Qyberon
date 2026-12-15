import { Prisma } from '@prisma/client';
import { parse as parseYaml } from 'yaml';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { getDefaultQueueClient, QueueClient } from '../../queues/queue.client';
import { ComparisonResult, ImpactFindingRecord } from '../changes/changes.service';
import { doesFindingMatchSubscription } from '../impact/impact.service';
import {
  parseAndValidateOpenApiSpec,
  SpecFormatName,
} from '../specifications/specifications.parser';
import { ApiVersionRecord } from '../specifications/specifications.service';
import {
  CompatibilityRules,
  compatibilityRulesSchema,
  CreateCompatibilitySuiteInput,
  RequiredEndpointRule,
  RunCompatibilityInput,
} from './compatibility.schema';

export type CompatibilityRunStatusName = 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED' | 'ERROR';

export interface CompatibilityCheckResultItem {
  ruleType: 'REQUIRED_ENDPOINT' | 'NO_BREAKING_CHANGES' | 'NO_WARNING_CHANGES';
  passed: boolean;
  message: string;
  endpointPath?: string;
  httpMethod?: string;
  details?: unknown;
}

export interface CompatibilityRunSummary {
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  requiredEndpointCount: number;
  evaluatedFindingsCount: number;
  breakingFindingsCount: number;
  warningFindingsCount: number;
  consumerScoped: boolean;
}

export interface CompatibilitySuiteRecord {
  id: string;
  apiServiceId: string;
  name: string;
  description: string | null;
  consumerServiceId: string | null;
  rulesJson: Prisma.JsonValue | CompatibilityRules;
  createdAt: Date;
  updatedAt: Date;
}

export interface CompatibilityRunRecord {
  id: string;
  suiteId: string;
  apiServiceId: string;
  apiVersionId: string;
  comparisonId: string | null;
  status: CompatibilityRunStatusName;
  summaryJson: Prisma.JsonValue | CompatibilityRunSummary;
  resultsJson: Prisma.JsonValue | { checks: CompatibilityCheckResultItem[] };
  executedAt: Date;
}

export interface ConsumerEndpointSubscription {
  httpMethod: string;
  endpointPath: string;
}

export interface CompatibilityRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  consumerBelongsToProject(consumerId: string, projectId: string): Promise<boolean>;
  findSuiteByNameAndApi(
    apiServiceId: string,
    name: string
  ): Promise<CompatibilitySuiteRecord | null>;
  createSuite(data: {
    apiServiceId: string;
    name: string;
    description: string | null;
    consumerServiceId: string | null;
    rules: CompatibilityRules;
  }): Promise<CompatibilitySuiteRecord>;
  findAllSuitesByApi(apiServiceId: string): Promise<CompatibilitySuiteRecord[]>;
  findSuiteByIdAndApi(
    suiteId: string,
    apiServiceId: string
  ): Promise<CompatibilitySuiteRecord | null>;
  deleteSuite(suiteId: string): Promise<void>;
  findVersionByIdAndApi(versionId: string, apiServiceId: string): Promise<ApiVersionRecord | null>;
  findComparisonWithFindings(
    comparisonId: string,
    apiServiceId: string
  ): Promise<ComparisonResult | null>;
  findConsumerSubscriptionsForApi(
    consumerServiceId: string,
    apiServiceId: string
  ): Promise<ConsumerEndpointSubscription[]>;
  createRun(data: {
    suiteId: string;
    apiServiceId: string;
    apiVersionId: string;
    comparisonId: string | null;
    status: CompatibilityRunStatusName;
    summary: CompatibilityRunSummary;
    results: { checks: CompatibilityCheckResultItem[] };
  }): Promise<CompatibilityRunRecord>;
  createPendingRun?(data: {
    suiteId: string;
    apiServiceId: string;
    apiVersionId: string;
    comparisonId: string | null;
  }): Promise<CompatibilityRunRecord>;
  markRunError?(runId: string, errorMessage: string): Promise<void>;
  findAllRunsBySuite(suiteId: string, apiServiceId: string): Promise<CompatibilityRunRecord[]>;
  findRunByIdAndSuite(
    runId: string,
    suiteId: string,
    apiServiceId: string
  ): Promise<CompatibilityRunRecord | null>;
}

export interface CompatibilityService {
  createSuite(
    userId: string,
    projectId: string,
    apiId: string,
    input: CreateCompatibilitySuiteInput
  ): Promise<CompatibilitySuiteRecord>;
  listApiSuites(
    userId: string,
    projectId: string,
    apiId: string
  ): Promise<CompatibilitySuiteRecord[]>;
  getSuiteById(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string
  ): Promise<CompatibilitySuiteRecord>;
  deleteSuite(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string
  ): Promise<void>;
  runCompatibilityCheck(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string,
    input: RunCompatibilityInput
  ): Promise<CompatibilityRunRecord>;
  queueCompatibilityCheck(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string,
    input: RunCompatibilityInput
  ): Promise<{ run: CompatibilityRunRecord; queued: true }>;
  listSuiteRuns(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string
  ): Promise<CompatibilityRunRecord[]>;
  getRunById(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string,
    runId: string
  ): Promise<CompatibilityRunRecord>;
}

export interface CompatibilityServiceDependencies {
  compatibilityRepository?: CompatibilityRepository;
  queueClient?: QueueClient;
}

function normalizePath(endpointPath: string): string {
  return endpointPath.trim().replace(/\/+$/, '') || '/';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toInputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

// Get the available HTTP methods and response status codes from the saved API specification.
export function extractSpecOperationsAndStatusCodes(
  rawSpecContent: string,
  specFormat: SpecFormatName
): Map<string, Set<number>> {
  parseAndValidateOpenApiSpec(rawSpecContent, specFormat);

  const parsed: unknown =
    specFormat === 'JSON'
      ? JSON.parse(rawSpecContent)
      : parseYaml(rawSpecContent, { maxAliasCount: 50 });

  const operationMap = new Map<string, Set<number>>();
  if (!isPlainObject(parsed) || !isPlainObject(parsed.paths)) {
    return operationMap;
  }

  const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

  for (const [rawPath, pathItem] of Object.entries(parsed.paths)) {
    if (!isPlainObject(pathItem)) {
      continue;
    }

    const normalizedPath = normalizePath(rawPath);

    for (const method of methods) {
      const operation = pathItem[method];
      if (!isPlainObject(operation)) {
        continue;
      }

      const statusCodes = new Set<number>();
      if (isPlainObject(operation.responses)) {
        for (const code of Object.keys(operation.responses)) {
          if (/^\d{3}$/.test(code)) {
            statusCodes.add(Number(code));
          }
        }
      }

      operationMap.set(`${method.toUpperCase()} ${normalizedPath}`, statusCodes);
    }
  }

  return operationMap;
}

export function evaluateRequiredEndpointRule(
  rule: RequiredEndpointRule,
  versionTag: string,
  operationMap: Map<string, Set<number>>
): CompatibilityCheckResultItem {
  const normalizedPath = normalizePath(rule.endpointPath);
  const key = `${rule.httpMethod} ${normalizedPath}`;
  const definedStatusCodes = operationMap.get(key);

  if (!definedStatusCodes) {
    return {
      ruleType: 'REQUIRED_ENDPOINT',
      passed: false,
      httpMethod: rule.httpMethod,
      endpointPath: normalizedPath,
      message: `Required endpoint ${key} is missing in version ${versionTag}`,
    };
  }

  if (rule.expectedStatusCodes && rule.expectedStatusCodes.length > 0) {
    const hasExpectedStatus = rule.expectedStatusCodes.some((code) => definedStatusCodes.has(code));
    if (!hasExpectedStatus) {
      return {
        ruleType: 'REQUIRED_ENDPOINT',
        passed: false,
        httpMethod: rule.httpMethod,
        endpointPath: normalizedPath,
        message: `Endpoint ${key} does not define any expected status code (${rule.expectedStatusCodes.join(', ')})`,
        details: {
          expectedStatusCodes: rule.expectedStatusCodes,
          definedStatusCodes: Array.from(definedStatusCodes).sort((a, b) => a - b),
        },
      };
    }

    return {
      ruleType: 'REQUIRED_ENDPOINT',
      passed: true,
      httpMethod: rule.httpMethod,
      endpointPath: normalizedPath,
      message: `Endpoint ${key} exists and defines expected status code(s)`,
      details: {
        expectedStatusCodes: rule.expectedStatusCodes,
        definedStatusCodes: Array.from(definedStatusCodes).sort((a, b) => a - b),
      },
    };
  }

  return {
    ruleType: 'REQUIRED_ENDPOINT',
    passed: true,
    httpMethod: rule.httpMethod,
    endpointPath: normalizedPath,
    message: `Endpoint ${key} exists in version ${versionTag}`,
  };
}

// Create a repository using Prisma to manage compatibility suites and run history.
function createPrismaCompatibilityRepository(): CompatibilityRepository {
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

    async consumerBelongsToProject(consumerId: string, projectId: string): Promise<boolean> {
      const consumer = await getPrismaClient().consumerService.findFirst({
        where: { id: consumerId, projectId },
        select: { id: true },
      });
      return consumer !== null;
    },

    async findSuiteByNameAndApi(
      apiServiceId: string,
      name: string
    ): Promise<CompatibilitySuiteRecord | null> {
      return getPrismaClient().compatibilitySuite.findFirst({
        where: { apiServiceId, name },
      });
    },

    async createSuite(data): Promise<CompatibilitySuiteRecord> {
      return getPrismaClient().compatibilitySuite.create({
        data: {
          apiServiceId: data.apiServiceId,
          name: data.name,
          description: data.description,
          consumerServiceId: data.consumerServiceId,
          rulesJson: toInputJson(data.rules),
        },
      });
    },

    async findAllSuitesByApi(apiServiceId: string): Promise<CompatibilitySuiteRecord[]> {
      return getPrismaClient().compatibilitySuite.findMany({
        where: { apiServiceId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findSuiteByIdAndApi(
      suiteId: string,
      apiServiceId: string
    ): Promise<CompatibilitySuiteRecord | null> {
      return getPrismaClient().compatibilitySuite.findFirst({
        where: { id: suiteId, apiServiceId },
      });
    },

    async deleteSuite(suiteId: string): Promise<void> {
      await getPrismaClient().compatibilitySuite.delete({
        where: { id: suiteId },
      });
    },

    async findVersionByIdAndApi(
      versionId: string,
      apiServiceId: string
    ): Promise<ApiVersionRecord | null> {
      return getPrismaClient().apiVersion.findFirst({
        where: { id: versionId, apiServiceId },
      });
    },

    async findComparisonWithFindings(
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

    async findConsumerSubscriptionsForApi(
      consumerServiceId: string,
      apiServiceId: string
    ): Promise<ConsumerEndpointSubscription[]> {
      return getPrismaClient().endpointDependency.findMany({
        where: { consumerServiceId, apiServiceId },
        select: { httpMethod: true, endpointPath: true },
      });
    },

    async createRun(data): Promise<CompatibilityRunRecord> {
      return getPrismaClient().compatibilityRun.create({
        data: {
          suiteId: data.suiteId,
          apiServiceId: data.apiServiceId,
          apiVersionId: data.apiVersionId,
          comparisonId: data.comparisonId,
          status: data.status,
          summaryJson: toInputJson(data.summary),
          resultsJson: toInputJson(data.results),
        },
      });
    },

    async createPendingRun(data): Promise<CompatibilityRunRecord> {
      return getPrismaClient().compatibilityRun.create({
        data: {
          suiteId: data.suiteId,
          apiServiceId: data.apiServiceId,
          apiVersionId: data.apiVersionId,
          comparisonId: data.comparisonId,
          status: 'PENDING',
          summaryJson: toInputJson({ queued: true }),
          resultsJson: toInputJson({ checks: [] }),
        },
      });
    },

    async markRunError(runId: string, errorMessage: string): Promise<void> {
      await getPrismaClient().compatibilityRun.update({
        where: { id: runId },
        data: {
          status: 'ERROR',
          summaryJson: toInputJson({ error: errorMessage }),
        },
      });
    },

    async findAllRunsBySuite(
      suiteId: string,
      apiServiceId: string
    ): Promise<CompatibilityRunRecord[]> {
      return getPrismaClient().compatibilityRun.findMany({
        where: { suiteId, apiServiceId },
        orderBy: { executedAt: 'desc' },
      });
    },

    async findRunByIdAndSuite(
      runId: string,
      suiteId: string,
      apiServiceId: string
    ): Promise<CompatibilityRunRecord | null> {
      return getPrismaClient().compatibilityRun.findFirst({
        where: { id: runId, suiteId, apiServiceId },
      });
    },
  };
}

// Create the compatibility service to manage suites and run compatibility checks.
export function createCompatibilityService(
  dependencies: CompatibilityServiceDependencies = {}
): CompatibilityService {
  const repository = dependencies.compatibilityRepository ?? createPrismaCompatibilityRepository();
  const queueClient = dependencies.queueClient ?? getDefaultQueueClient();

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

  async function ensureSuiteAccess(
    userId: string,
    projectId: string,
    apiId: string,
    suiteId: string
  ): Promise<CompatibilitySuiteRecord> {
    await ensureApiAccess(userId, projectId, apiId);

    const suite = await repository.findSuiteByIdAndApi(suiteId, apiId);
    if (!suite) {
      throw new AppError('Compatibility suite not found', 404, 'SUITE_NOT_FOUND');
    }

    return suite;
  }

  return {
    async createSuite(
      userId: string,
      projectId: string,
      apiId: string,
      input: CreateCompatibilitySuiteInput
    ): Promise<CompatibilitySuiteRecord> {
      await ensureApiAccess(userId, projectId, apiId);

      if (input.consumerServiceId) {
        const consumerInProject = await repository.consumerBelongsToProject(
          input.consumerServiceId,
          projectId
        );
        if (!consumerInProject) {
          throw new AppError('Consumer service not found', 404, 'CONSUMER_NOT_FOUND');
        }
      }

      const duplicate = await repository.findSuiteByNameAndApi(apiId, input.name);
      if (duplicate) {
        throw new AppError(
          'A compatibility suite with this name already exists for this API',
          409,
          'SUITE_NAME_CONFLICT'
        );
      }

      try {
        return await repository.createSuite({
          apiServiceId: apiId,
          name: input.name,
          description: input.description ?? null,
          consumerServiceId: input.consumerServiceId ?? null,
          rules: input.rules,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A compatibility suite with this name already exists for this API',
            409,
            'SUITE_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listApiSuites(
      userId: string,
      projectId: string,
      apiId: string
    ): Promise<CompatibilitySuiteRecord[]> {
      await ensureApiAccess(userId, projectId, apiId);

      const suites = await repository.findAllSuitesByApi(apiId);
      return [...suites].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },

    async getSuiteById(
      userId: string,
      projectId: string,
      apiId: string,
      suiteId: string
    ): Promise<CompatibilitySuiteRecord> {
      return ensureSuiteAccess(userId, projectId, apiId, suiteId);
    },

    async deleteSuite(
      userId: string,
      projectId: string,
      apiId: string,
      suiteId: string
    ): Promise<void> {
      await ensureSuiteAccess(userId, projectId, apiId, suiteId);
      await repository.deleteSuite(suiteId);
    },

    async runCompatibilityCheck(
      userId: string,
      projectId: string,
      apiId: string,
      suiteId: string,
      input: RunCompatibilityInput
    ): Promise<CompatibilityRunRecord> {
      const suite = await ensureSuiteAccess(userId, projectId, apiId, suiteId);
      const rules = compatibilityRulesSchema.parse(suite.rulesJson);

      const version = await repository.findVersionByIdAndApi(input.apiVersionId, apiId);
      if (!version) {
        throw new AppError('API version not found', 404, 'VERSION_NOT_FOUND');
      }

      const operationMap = extractSpecOperationsAndStatusCodes(
        version.rawSpecContent,
        version.specFormat
      );

      const checks: CompatibilityCheckResultItem[] = rules.requiredEndpoints.map((rule) =>
        evaluateRequiredEndpointRule(rule, version.versionTag, operationMap)
      );

      let evaluatedFindings: ImpactFindingRecord[] = [];
      let breakingFindingsCount = 0;
      let warningFindingsCount = 0;

      if (input.comparisonId) {
        const comparisonResult = await repository.findComparisonWithFindings(
          input.comparisonId,
          apiId
        );
        if (!comparisonResult) {
          throw new AppError('Diff comparison not found', 404, 'COMPARISON_NOT_FOUND');
        }

        if (suite.consumerServiceId) {
          const subscriptions = await repository.findConsumerSubscriptionsForApi(
            suite.consumerServiceId,
            apiId
          );
          evaluatedFindings = comparisonResult.findings.filter((finding) =>
            subscriptions.some((sub) => doesFindingMatchSubscription(finding, sub))
          );
        } else {
          evaluatedFindings = comparisonResult.findings;
        }

        const breakingFindings = evaluatedFindings.filter((item) => item.severity === 'BREAKING');
        const warningFindings = evaluatedFindings.filter((item) => item.severity === 'WARNING');
        breakingFindingsCount = breakingFindings.length;
        warningFindingsCount = warningFindings.length;

        if (rules.failOnBreaking) {
          checks.push({
            ruleType: 'NO_BREAKING_CHANGES',
            passed: breakingFindingsCount === 0,
            message:
              breakingFindingsCount === 0
                ? 'No breaking changes detected for configured scope'
                : `Detected ${breakingFindingsCount} breaking change(s)`,
            details: breakingFindings.map((item) => ({
              changeType: item.changeType,
              httpMethod: item.httpMethod,
              endpointPath: item.endpointPath,
              description: item.description,
            })),
          });
        }

        if (rules.failOnWarning) {
          checks.push({
            ruleType: 'NO_WARNING_CHANGES',
            passed: warningFindingsCount === 0,
            message:
              warningFindingsCount === 0
                ? 'No warning-level changes detected for configured scope'
                : `Detected ${warningFindingsCount} warning-level change(s)`,
            details: warningFindings.map((item) => ({
              changeType: item.changeType,
              httpMethod: item.httpMethod,
              endpointPath: item.endpointPath,
              description: item.description,
            })),
          });
        }
      }

      const passedChecks = checks.filter((item) => item.passed).length;
      const failedChecks = checks.length - passedChecks;
      const status: CompatibilityRunStatusName = failedChecks === 0 ? 'PASSED' : 'FAILED';

      const summary: CompatibilityRunSummary = {
        totalChecks: checks.length,
        passedChecks,
        failedChecks,
        requiredEndpointCount: rules.requiredEndpoints.length,
        evaluatedFindingsCount: evaluatedFindings.length,
        breakingFindingsCount,
        warningFindingsCount,
        consumerScoped: Boolean(suite.consumerServiceId),
      };

      return repository.createRun({
        suiteId,
        apiServiceId: apiId,
        apiVersionId: input.apiVersionId,
        comparisonId: input.comparisonId ?? null,
        status,
        summary,
        results: { checks },
      });
    },

    async queueCompatibilityCheck(
      userId: string,
      projectId: string,
      apiId: string,
      suiteId: string,
      input: RunCompatibilityInput
    ): Promise<{ run: CompatibilityRunRecord; queued: true }> {
      await ensureSuiteAccess(userId, projectId, apiId, suiteId);

      const version = await repository.findVersionByIdAndApi(input.apiVersionId, apiId);
      if (!version) {
        throw new AppError('API version not found', 404, 'VERSION_NOT_FOUND');
      }

      if (input.comparisonId) {
        const comparisonResult = await repository.findComparisonWithFindings(
          input.comparisonId,
          apiId
        );
        if (!comparisonResult) {
          throw new AppError('Diff comparison not found', 404, 'COMPARISON_NOT_FOUND');
        }
      }

      if (!queueClient.isEnabled()) {
        throw new AppError(
          'Background workers are currently disabled',
          503,
          'WORKERS_DISABLED'
        );
      }

      if (!repository.createPendingRun) {
        throw new AppError(
          'Pending compatibility run creation is not supported by the configured repository',
          500,
          'INTERNAL_SERVER_ERROR'
        );
      }

      const pendingRun = await repository.createPendingRun({
        suiteId,
        apiServiceId: apiId,
        apiVersionId: input.apiVersionId,
        comparisonId: input.comparisonId ?? null,
      });

      try {
        await queueClient.enqueueCompatibilityRunJob({
          runId: pendingRun.id,
          suiteId,
          apiServiceId: apiId,
          apiVersionId: input.apiVersionId,
          comparisonId: input.comparisonId ?? null,
          userId,
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Failed to enqueue compatibility run job';
        if (repository.markRunError) {
          await repository.markRunError(pendingRun.id, message).catch(() => undefined);
        }
        throw err;
      }

      return { run: pendingRun, queued: true };
    },

    async listSuiteRuns(
      userId: string,
      projectId: string,
      apiId: string,
      suiteId: string
    ): Promise<CompatibilityRunRecord[]> {
      await ensureSuiteAccess(userId, projectId, apiId, suiteId);

      const runs = await repository.findAllRunsBySuite(suiteId, apiId);
      return [...runs].sort((a, b) => b.executedAt.getTime() - a.executedAt.getTime());
    },

    async getRunById(
      userId: string,
      projectId: string,
      apiId: string,
      suiteId: string,
      runId: string
    ): Promise<CompatibilityRunRecord> {
      await ensureSuiteAccess(userId, projectId, apiId, suiteId);

      const run = await repository.findRunByIdAndSuite(runId, suiteId, apiId);
      if (!run) {
        throw new AppError('Compatibility run not found', 404, 'RUN_NOT_FOUND');
      }

      return run;
    },
  };
}
