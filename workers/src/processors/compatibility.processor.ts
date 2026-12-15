import { Prisma } from '@prisma/client';
import { ConnectionOptions, Job, Worker } from 'bullmq';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { getPrismaClient } from '../db/prisma';
import { FindingSeverityName, SpecFormatName } from '../lib/oasdiff';
import { QUEUE_NAMES } from '../lib/redis';

export interface CompatibilityRunJobData {
  runId: string;
  suiteId: string;
  apiServiceId: string;
  apiVersionId: string;
  comparisonId: string | null;
  userId: string;
}

const requiredEndpointSchema = z.object({
  httpMethod: z.string().trim().toUpperCase(),
  endpointPath: z.string().trim(),
  expectedStatusCodes: z.array(z.number().int()).optional(),
});

const suiteRulesSchema = z.object({
  failOnBreaking: z.boolean().default(true),
  failOnWarning: z.boolean().default(false),
  requiredEndpoints: z.array(requiredEndpointSchema).default([]),
});

export interface CompatibilityCheckItem {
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

export interface WorkerSuiteRecord {
  id: string;
  consumerServiceId: string | null;
  rulesJson: unknown;
}

export interface WorkerApiVersionRecord {
  id: string;
  versionTag: string;
  specFormat: SpecFormatName;
  rawSpecContent: string;
}

export interface WorkerFindingRecord {
  severity: FindingSeverityName;
  changeType: string;
  endpointPath: string;
  httpMethod: string;
  description: string;
}

export interface WorkerSubscriptionRecord {
  httpMethod: string;
  endpointPath: string;
}

export interface CompatibilityJobRepository {
  markRunning(runId: string): Promise<void>;
  findSuite(suiteId: string, apiServiceId: string): Promise<WorkerSuiteRecord | null>;
  findVersion(versionId: string, apiServiceId: string): Promise<WorkerApiVersionRecord | null>;
  findComparisonFindings(
    comparisonId: string,
    apiServiceId: string
  ): Promise<WorkerFindingRecord[] | null>;
  findConsumerSubscriptions(
    consumerServiceId: string,
    apiServiceId: string
  ): Promise<WorkerSubscriptionRecord[]>;
  saveCompletedRun(
    runId: string,
    status: 'PASSED' | 'FAILED',
    summary: CompatibilityRunSummary,
    results: { checks: CompatibilityCheckItem[] }
  ): Promise<void>;
  markError(runId: string, errorMessage: string): Promise<void>;
}

export interface CompatibilityProcessorDependencies {
  repository?: CompatibilityJobRepository;
}

function normalizePath(endpointPath: string): string {
  return endpointPath.trim().replace(/\/+$/, '') || '/';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractOperationsAndStatusCodes(
  rawSpecContent: string,
  specFormat: SpecFormatName
): Map<string, Set<number>> {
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

    const normalized = normalizePath(rawPath);
    for (const method of methods) {
      const operation = pathItem[method];
      if (!isPlainObject(operation)) {
        continue;
      }

      const codes = new Set<number>();
      if (isPlainObject(operation.responses)) {
        for (const code of Object.keys(operation.responses)) {
          if (/^\d{3}$/.test(code)) {
            codes.add(Number(code));
          }
        }
      }
      operationMap.set(`${method.toUpperCase()} ${normalized}`, codes);
    }
  }

  return operationMap;
}

function doesFindingMatchSubscription(
  finding: WorkerFindingRecord,
  subscription: WorkerSubscriptionRecord
): boolean {
  if (normalizePath(finding.endpointPath) !== normalizePath(subscription.endpointPath)) {
    return false;
  }

  const findingMethod = finding.httpMethod.trim().toUpperCase();
  const subMethod = subscription.httpMethod.trim().toUpperCase();
  return findingMethod === 'ALL' || subMethod === 'ALL' || findingMethod === subMethod;
}

function toInputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function createPrismaCompatibilityJobRepository(): CompatibilityJobRepository {
  return {
    async markRunning(runId: string): Promise<void> {
      await getPrismaClient().compatibilityRun.update({
        where: { id: runId },
        data: { status: 'RUNNING' },
      });
    },

    async findSuite(suiteId, apiServiceId) {
      return getPrismaClient().compatibilitySuite.findFirst({
        where: { id: suiteId, apiServiceId },
        select: { id: true, consumerServiceId: true, rulesJson: true },
      });
    },

    async findVersion(versionId, apiServiceId) {
      return getPrismaClient().apiVersion.findFirst({
        where: { id: versionId, apiServiceId },
        select: { id: true, versionTag: true, specFormat: true, rawSpecContent: true },
      });
    },

    async findComparisonFindings(comparisonId, apiServiceId) {
      const comparison = await getPrismaClient().diffComparison.findFirst({
        where: { id: comparisonId, apiServiceId },
        include: { findings: { orderBy: { createdAt: 'asc' } } },
      });
      return comparison ? comparison.findings : null;
    },

    async findConsumerSubscriptions(consumerServiceId, apiServiceId) {
      return getPrismaClient().endpointDependency.findMany({
        where: { consumerServiceId, apiServiceId },
        select: { httpMethod: true, endpointPath: true },
      });
    },

    async saveCompletedRun(runId, status, summary, results): Promise<void> {
      await getPrismaClient().compatibilityRun.update({
        where: { id: runId },
        data: {
          status,
          summaryJson: toInputJson(summary),
          resultsJson: toInputJson(results),
          executedAt: new Date(),
        },
      });
    },

    async markError(runId: string, errorMessage: string): Promise<void> {
      await getPrismaClient().compatibilityRun.update({
        where: { id: runId },
        data: {
          status: 'ERROR',
          summaryJson: toInputJson({ error: errorMessage }),
          executedAt: new Date(),
        },
      });
    },
  };
}

// Process a queued compatibility run: PENDING -> RUNNING -> PASSED | FAILED (or ERROR).
export async function processCompatibilityRunJob(
  data: CompatibilityRunJobData,
  dependencies: CompatibilityProcessorDependencies = {}
): Promise<{ status: 'PASSED' | 'FAILED'; summary: CompatibilityRunSummary }> {
  const repository = dependencies.repository ?? createPrismaCompatibilityJobRepository();

  await repository.markRunning(data.runId);

  try {
    const [suite, version] = await Promise.all([
      repository.findSuite(data.suiteId, data.apiServiceId),
      repository.findVersion(data.apiVersionId, data.apiServiceId),
    ]);

    if (!suite || !version) {
      throw new Error('Compatibility suite or API version not found for queued run');
    }

    const rules = suiteRulesSchema.parse(suite.rulesJson);
    const operationMap = extractOperationsAndStatusCodes(
      version.rawSpecContent,
      version.specFormat
    );

    const checks: CompatibilityCheckItem[] = rules.requiredEndpoints.map((rule) => {
      const normalizedPath = normalizePath(rule.endpointPath);
      const key = `${rule.httpMethod} ${normalizedPath}`;
      const definedCodes = operationMap.get(key);

      if (!definedCodes) {
        return {
          ruleType: 'REQUIRED_ENDPOINT',
          passed: false,
          httpMethod: rule.httpMethod,
          endpointPath: normalizedPath,
          message: `Required endpoint ${key} is missing in version ${version.versionTag}`,
        };
      }

      if (rule.expectedStatusCodes && rule.expectedStatusCodes.length > 0) {
        const matched = rule.expectedStatusCodes.some((code) => definedCodes.has(code));
        if (!matched) {
          return {
            ruleType: 'REQUIRED_ENDPOINT',
            passed: false,
            httpMethod: rule.httpMethod,
            endpointPath: normalizedPath,
            message: `Endpoint ${key} does not define any expected status code (${rule.expectedStatusCodes.join(', ')})`,
          };
        }
      }

      return {
        ruleType: 'REQUIRED_ENDPOINT',
        passed: true,
        httpMethod: rule.httpMethod,
        endpointPath: normalizedPath,
        message: `Endpoint ${key} passed contract verification`,
      };
    });

    let evaluatedFindings: WorkerFindingRecord[] = [];
    let breakingFindingsCount = 0;
    let warningFindingsCount = 0;

    if (data.comparisonId) {
      const allFindings = await repository.findComparisonFindings(
        data.comparisonId,
        data.apiServiceId
      );
      if (!allFindings) {
        throw new Error('Diff comparison not found for queued compatibility run');
      }

      if (suite.consumerServiceId) {
        const subscriptions = await repository.findConsumerSubscriptions(
          suite.consumerServiceId,
          data.apiServiceId
        );
        evaluatedFindings = allFindings.filter((finding) =>
          subscriptions.some((sub) => doesFindingMatchSubscription(finding, sub))
        );
      } else {
        evaluatedFindings = allFindings;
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
        });
      }
    }

    const passedChecks = checks.filter((item) => item.passed).length;
    const failedChecks = checks.length - passedChecks;
    const status: 'PASSED' | 'FAILED' = failedChecks === 0 ? 'PASSED' : 'FAILED';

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

    await repository.saveCompletedRun(data.runId, status, summary, { checks });

    console.info(
      JSON.stringify({
        level: 'info',
        message: 'Compatibility run job completed',
        runId: data.runId,
        status,
        totalChecks: summary.totalChecks,
        failedChecks: summary.failedChecks,
        timestamp: new Date().toISOString(),
      })
    );

    return { status, summary };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown compatibility worker error';
    await repository.markError(data.runId, errorMessage);

    console.error(
      JSON.stringify({
        level: 'error',
        message: 'Compatibility run job failed',
        runId: data.runId,
        error: errorMessage,
        timestamp: new Date().toISOString(),
      })
    );

    throw err;
  }
}

// Create the BullMQ Worker listening on the compatibility runs queue.
export function createCompatibilityWorker(
  connection: ConnectionOptions,
  concurrency: number
): Worker<CompatibilityRunJobData> {
  return new Worker<CompatibilityRunJobData>(
    QUEUE_NAMES.COMPATIBILITY_RUNS,
    async (job: Job<CompatibilityRunJobData>) => {
      await processCompatibilityRunJob(job.data);
    },
    { connection, concurrency }
  );
}
