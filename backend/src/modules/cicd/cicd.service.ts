import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  createCliOasdiffRunner,
  FindingSeverityName,
  OasdiffRunner,
  RawOasdiffFinding,
} from '../changes/oasdiff.runner';
import { compatibilityRulesSchema } from '../compatibility/compatibility.schema';
import {
  CompatibilityCheckResultItem,
  CompatibilitySuiteRecord,
  evaluateRequiredEndpointRule,
  extractSpecOperationsAndStatusCodes,
} from '../compatibility/compatibility.service';
import { ApiSubscriptionRecord, doesFindingMatchSubscription } from '../impact/impact.service';
import { NotificationEventType } from '../notifications/notifications.schema';
import { parseAndValidateOpenApiSpec } from '../specifications/specifications.parser';
import { ApiVersionRecord } from '../specifications/specifications.service';
import { CiCheckInput, CreateApiKeyInput } from './cicd.schema';

export type CiCheckDecisionName = 'PASS' | 'WARN' | 'FAIL';

export interface ProjectApiKeyRecord {
  id: string;
  projectId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export type SafeProjectApiKeyRecord = Omit<ProjectApiKeyRecord, 'keyHash'>;

export interface CreateApiKeyResult {
  apiKey: SafeProjectApiKeyRecord;
  rawKey: string;
}

export interface CiCheckRunRecord {
  id: string;
  projectId: string;
  apiServiceId: string;
  apiKeyId: string | null;
  baseVersionTag: string;
  decision: CiCheckDecisionName;
  branch: string | null;
  commitSha: string | null;
  pullRequestNumber: number | null;
  summaryJson: Prisma.JsonValue | Record<string, unknown>;
  createdAt: Date;
}

export interface CiImpactedConsumer {
  consumerId: string;
  name: string;
  ownerTeam: string;
  contactEmail: string;
  highestSeverity: FindingSeverityName;
  breakingCount: number;
  warningCount: number;
  matchedFindingsCount: number;
}

export interface CiSuiteEvaluationResult {
  suiteId: string;
  suiteName: string;
  consumerServiceId: string | null;
  status: 'PASSED' | 'FAILED';
  passedChecks: number;
  failedChecks: number;
  checks: CompatibilityCheckResultItem[];
}

export interface CiCheckSummary {
  totalChanges: number;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  impactedConsumersCount: number;
  suitesEvaluated: number;
  suitesFailed: number;
  repository?: string;
}

export interface CiCheckResult {
  decision: CiCheckDecisionName;
  checkRunId: string;
  baseVersionTag: string;
  summary: CiCheckSummary;
  findings: RawOasdiffFinding[];
  impactedConsumers: CiImpactedConsumer[];
  suiteResults: CiSuiteEvaluationResult[];
}

export type CiEventNotifier = (
  projectId: string,
  eventType: Extract<NotificationEventType, 'BREAKING_CHANGE' | 'COMPATIBILITY_FAILED'>,
  payload: Record<string, unknown>
) => Promise<void>;

export interface CicdRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findKeyByNameAndProject(projectId: string, name: string): Promise<ProjectApiKeyRecord | null>;
  createApiKey(data: {
    projectId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    expiresAt: Date | null;
  }): Promise<ProjectApiKeyRecord>;
  findAllKeysByProject(projectId: string): Promise<ProjectApiKeyRecord[]>;
  findKeyByIdAndProject(keyId: string, projectId: string): Promise<ProjectApiKeyRecord | null>;
  revokeApiKey(keyId: string, revokedAt: Date): Promise<void>;
  findKeyByHash(keyHash: string): Promise<ProjectApiKeyRecord | null>;
  touchKeyLastUsed(keyId: string, lastUsedAt: Date): Promise<void>;
  findLatestVersionByApi(apiServiceId: string): Promise<ApiVersionRecord | null>;
  findVersionByTagAndApi(
    apiServiceId: string,
    versionTag: string
  ): Promise<ApiVersionRecord | null>;
  findApiSubscriptions(apiServiceId: string): Promise<ApiSubscriptionRecord[]>;
  findCompatibilitySuitesByApi(apiServiceId: string): Promise<CompatibilitySuiteRecord[]>;
  createCiCheckRun(data: {
    projectId: string;
    apiServiceId: string;
    apiKeyId: string;
    baseVersionTag: string;
    decision: CiCheckDecisionName;
    branch: string | null;
    commitSha: string | null;
    pullRequestNumber: number | null;
    summary: CiCheckSummary;
  }): Promise<CiCheckRunRecord>;
  findCiCheckRunsByApi(projectId: string, apiServiceId: string): Promise<CiCheckRunRecord[]>;
}

export interface CicdService {
  createApiKey(
    userId: string,
    projectId: string,
    input: CreateApiKeyInput
  ): Promise<CreateApiKeyResult>;
  listApiKeys(userId: string, projectId: string): Promise<SafeProjectApiKeyRecord[]>;
  revokeApiKey(userId: string, projectId: string, keyId: string): Promise<void>;
  authenticateApiKey(rawKey: string): Promise<{ keyId: string; projectId: string }>;
  executeCiCheck(rawKey: string, input: CiCheckInput): Promise<CiCheckResult>;
  listCiCheckRuns(
    userId: string,
    projectId: string,
    apiId: string
  ): Promise<CiCheckRunRecord[]>;
}

export interface CicdServiceDependencies {
  cicdRepository?: CicdRepository;
  oasdiffRunner?: OasdiffRunner;
  onCiEvent?: CiEventNotifier;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

function toSafeApiKey(record: ProjectApiKeyRecord): SafeProjectApiKeyRecord {
  const { keyHash: _omitted, ...safeKey } = record;
  return safeKey;
}

function toInputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function getHighestSeverity(severities: FindingSeverityName[]): FindingSeverityName {
  if (severities.includes('BREAKING')) {
    return 'BREAKING';
  }
  if (severities.includes('WARNING')) {
    return 'WARNING';
  }
  return 'INFO';
}

function logCiEventDispatchError(
  projectId: string,
  eventType: Extract<NotificationEventType, 'BREAKING_CHANGE' | 'COMPATIBILITY_FAILED'>,
  checkRunId: string,
  err: unknown
): void {
  const errorMessage = err instanceof Error ? err.message : String(err);
  const errorStack = err instanceof Error ? err.stack : undefined;

  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Failed to dispatch CI/CD notification event',
      projectId,
      eventType,
      checkRunId,
      error: errorMessage,
      ...(errorStack ? { stack: errorStack } : {}),
      timestamp: new Date().toISOString(),
    })
  );
}

function matchFindingsToConsumers(
  findings: RawOasdiffFinding[],
  subscriptions: ApiSubscriptionRecord[]
): CiImpactedConsumer[] {
  const map = new Map<
    string,
    {
      consumerId: string;
      name: string;
      ownerTeam: string;
      contactEmail: string;
      matched: RawOasdiffFinding[];
    }
  >();

  for (const sub of subscriptions) {
    const matched = findings.filter((finding) => doesFindingMatchSubscription(finding, sub));
    if (matched.length === 0) {
      continue;
    }

    let entry = map.get(sub.consumerServiceId);
    if (!entry) {
      entry = {
        consumerId: sub.consumerServiceId,
        name: sub.consumerName,
        ownerTeam: sub.ownerTeam,
        contactEmail: sub.contactEmail,
        matched: [],
      };
      map.set(sub.consumerServiceId, entry);
    }
    entry.matched.push(...matched);
  }

  return Array.from(map.values())
    .map((entry) => ({
      consumerId: entry.consumerId,
      name: entry.name,
      ownerTeam: entry.ownerTeam,
      contactEmail: entry.contactEmail,
      highestSeverity: getHighestSeverity(entry.matched.map((item) => item.severity)),
      breakingCount: entry.matched.filter((item) => item.severity === 'BREAKING').length,
      warningCount: entry.matched.filter((item) => item.severity === 'WARNING').length,
      matchedFindingsCount: entry.matched.length,
    }))
    .sort((a, b) => b.breakingCount - a.breakingCount || a.name.localeCompare(b.name));
}

// Create a database repository to store CI/CD API keys and pull request check records.
function createPrismaCicdRepository(): CicdRepository {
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

    async findKeyByNameAndProject(projectId, name) {
      return getPrismaClient().projectApiKey.findFirst({
        where: { projectId, name },
      });
    },

    async createApiKey(data) {
      return getPrismaClient().projectApiKey.create({ data });
    },

    async findAllKeysByProject(projectId) {
      return getPrismaClient().projectApiKey.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findKeyByIdAndProject(keyId, projectId) {
      return getPrismaClient().projectApiKey.findFirst({
        where: { id: keyId, projectId },
      });
    },

    async revokeApiKey(keyId, revokedAt) {
      await getPrismaClient().projectApiKey.update({
        where: { id: keyId },
        data: { revokedAt },
      });
    },

    async findKeyByHash(keyHash) {
      return getPrismaClient().projectApiKey.findUnique({
        where: { keyHash },
      });
    },

    async touchKeyLastUsed(keyId, lastUsedAt) {
      await getPrismaClient().projectApiKey.update({
        where: { id: keyId },
        data: { lastUsedAt },
      });
    },

    async findLatestVersionByApi(apiServiceId) {
      return getPrismaClient().apiVersion.findFirst({
        where: { apiServiceId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findVersionByTagAndApi(apiServiceId, versionTag) {
      return getPrismaClient().apiVersion.findUnique({
        where: {
          apiServiceId_versionTag: {
            apiServiceId,
            versionTag,
          },
        },
      });
    },

    async findApiSubscriptions(apiServiceId) {
      const rows = await getPrismaClient().endpointDependency.findMany({
        where: { apiServiceId },
        include: {
          consumerService: {
            select: {
              id: true,
              name: true,
              ownerTeam: true,
              contactEmail: true,
            },
          },
        },
      });

      return rows.map((row) => ({
        dependencyId: row.id,
        consumerServiceId: row.consumerService.id,
        consumerName: row.consumerService.name,
        ownerTeam: row.consumerService.ownerTeam,
        contactEmail: row.consumerService.contactEmail,
        httpMethod: row.httpMethod,
        endpointPath: row.endpointPath,
        notes: row.notes,
      }));
    },

    async findCompatibilitySuitesByApi(apiServiceId) {
      return getPrismaClient().compatibilitySuite.findMany({
        where: { apiServiceId },
        orderBy: { createdAt: 'asc' },
      });
    },

    async createCiCheckRun(data) {
      return getPrismaClient().ciCheckRun.create({
        data: {
          projectId: data.projectId,
          apiServiceId: data.apiServiceId,
          apiKeyId: data.apiKeyId,
          baseVersionTag: data.baseVersionTag,
          decision: data.decision,
          branch: data.branch,
          commitSha: data.commitSha,
          pullRequestNumber: data.pullRequestNumber,
          summaryJson: toInputJson(data.summary),
        },
      });
    },

    async findCiCheckRunsByApi(projectId, apiServiceId) {
      return getPrismaClient().ciCheckRun.findMany({
        where: { projectId, apiServiceId },
        orderBy: { createdAt: 'desc' },
      });
    },
  };
}

// Create the CI/CD service to manage API keys and check OpenAPI changes in pull requests.
export function createCicdService(dependencies: CicdServiceDependencies = {}): CicdService {
  const repository = dependencies.cicdRepository ?? createPrismaCicdRepository();
  const oasdiffRunner = dependencies.oasdiffRunner ?? createCliOasdiffRunner();
  const onCiEvent = dependencies.onCiEvent;

  async function ensureProjectAccess(userId: string, projectId: string): Promise<void> {
    const hasAccess = await repository.projectBelongsToUser(projectId, userId);
    if (!hasAccess) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }
  }

  async function authenticateApiKeyInternal(
    rawKey: string
  ): Promise<{ keyId: string; projectId: string }> {
    const trimmed = rawKey.trim();
    if (!trimmed.startsWith('qyb_') || trimmed.length < 16) {
      throw new AppError('Invalid or missing CI/CD API key', 401, 'INVALID_API_KEY');
    }

    const keyHash = hashApiKey(trimmed);
    const record = await repository.findKeyByHash(keyHash);
    if (!record) {
      throw new AppError('Invalid or missing CI/CD API key', 401, 'INVALID_API_KEY');
    }

    if (record.revokedAt !== null) {
      throw new AppError('This CI/CD API key has been revoked', 401, 'INVALID_API_KEY');
    }

    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      throw new AppError('This CI/CD API key has expired', 401, 'INVALID_API_KEY');
    }

    await repository.touchKeyLastUsed(record.id, new Date());
    return { keyId: record.id, projectId: record.projectId };
  }

  return {
    async createApiKey(userId, projectId, input): Promise<CreateApiKeyResult> {
      await ensureProjectAccess(userId, projectId);

      const duplicate = await repository.findKeyByNameAndProject(projectId, input.name);
      if (duplicate) {
        throw new AppError(
          'An API key with this name already exists in this project',
          409,
          'API_KEY_NAME_CONFLICT'
        );
      }

      const rawKey = `qyb_${crypto.randomBytes(16).toString('hex')}`;
      const keyPrefix = `${rawKey.slice(0, 12)}...`;
      const keyHash = hashApiKey(rawKey);
      const expiresAt = input.expiresInDays
        ? new Date(Date.now() + input.expiresInDays * 86_400_000)
        : null;

      try {
        const created = await repository.createApiKey({
          projectId,
          name: input.name,
          keyPrefix,
          keyHash,
          expiresAt,
        });
        return {
          apiKey: toSafeApiKey(created),
          rawKey,
        };
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'An API key with this name already exists in this project',
            409,
            'API_KEY_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listApiKeys(userId, projectId): Promise<SafeProjectApiKeyRecord[]> {
      await ensureProjectAccess(userId, projectId);
      const keys = await repository.findAllKeysByProject(projectId);
      return [...keys]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(toSafeApiKey);
    },

    async revokeApiKey(userId, projectId, keyId): Promise<void> {
      await ensureProjectAccess(userId, projectId);
      const existing = await repository.findKeyByIdAndProject(keyId, projectId);
      if (!existing) {
        throw new AppError('CI/CD API key not found', 404, 'API_KEY_NOT_FOUND');
      }

      if (!existing.revokedAt) {
        await repository.revokeApiKey(keyId, new Date());
      }
    },

    authenticateApiKey: authenticateApiKeyInternal,

    async executeCiCheck(rawKey, input): Promise<CiCheckResult> {
      const { keyId, projectId } = await authenticateApiKeyInternal(rawKey);

      const apiInProject = await repository.apiBelongsToProject(input.apiServiceId, projectId);
      if (!apiInProject) {
        throw new AppError('API service not found', 404, 'API_NOT_FOUND');
      }

      parseAndValidateOpenApiSpec(input.rawSpecContent, input.specFormat);

      const baseline = input.baseVersionTag
        ? await repository.findVersionByTagAndApi(input.apiServiceId, input.baseVersionTag)
        : await repository.findLatestVersionByApi(input.apiServiceId);

      if (!baseline) {
        throw new AppError(
          input.baseVersionTag
            ? `Baseline version "${input.baseVersionTag}" was not found for this API`
            : 'No baseline API version exists yet; upload a specification version first',
          400,
          'NO_BASELINE_VERSION'
        );
      }

      const findings = await oasdiffRunner.runDiff(
        baseline.rawSpecContent,
        input.rawSpecContent,
        {
          baseFormat: baseline.specFormat,
          targetFormat: input.specFormat,
        }
      );

      const breakingCount = findings.filter((item) => item.severity === 'BREAKING').length;
      const warningCount = findings.filter((item) => item.severity === 'WARNING').length;
      const infoCount = findings.filter((item) => item.severity === 'INFO').length;

      const subscriptions = await repository.findApiSubscriptions(input.apiServiceId);
      const impactedConsumers = matchFindingsToConsumers(findings, subscriptions);

      const suiteResults: CiSuiteEvaluationResult[] = [];
      if (input.runCompatibilitySuites) {
        const suites = await repository.findCompatibilitySuitesByApi(input.apiServiceId);
        const operationMap = extractSpecOperationsAndStatusCodes(
          input.rawSpecContent,
          input.specFormat
        );

        for (const suite of suites) {
          const rules = compatibilityRulesSchema.parse(suite.rulesJson);
          const checks: CompatibilityCheckResultItem[] = rules.requiredEndpoints.map((rule) =>
            evaluateRequiredEndpointRule(rule, 'candidate', operationMap)
          );

          const relevantFindings = suite.consumerServiceId
            ? findings.filter((finding) =>
              subscriptions
                .filter((sub) => sub.consumerServiceId === suite.consumerServiceId)
                .some((sub) => doesFindingMatchSubscription(finding, sub))
            )
            : findings;

          const suiteBreakingCount = relevantFindings.filter(
            (item) => item.severity === 'BREAKING'
          ).length;
          const suiteWarningCount = relevantFindings.filter(
            (item) => item.severity === 'WARNING'
          ).length;

          if (rules.failOnBreaking) {
            checks.push({
              ruleType: 'NO_BREAKING_CHANGES',
              passed: suiteBreakingCount === 0,
              message:
                suiteBreakingCount === 0
                  ? 'No breaking changes detected for suite scope'
                  : `Detected ${suiteBreakingCount} breaking change(s)`,
            });
          }

          if (rules.failOnWarning) {
            checks.push({
              ruleType: 'NO_WARNING_CHANGES',
              passed: suiteWarningCount === 0,
              message:
                suiteWarningCount === 0
                  ? 'No warning-level changes detected for suite scope'
                  : `Detected ${suiteWarningCount} warning-level change(s)`,
            });
          }

          const passedChecks = checks.filter((item) => item.passed).length;
          const failedChecks = checks.length - passedChecks;

          suiteResults.push({
            suiteId: suite.id,
            suiteName: suite.name,
            consumerServiceId: suite.consumerServiceId,
            status: failedChecks === 0 ? 'PASSED' : 'FAILED',
            passedChecks,
            failedChecks,
            checks,
          });
        }
      }

      const suitesFailed = suiteResults.filter((item) => item.status === 'FAILED').length;

      let decision: CiCheckDecisionName = 'PASS';
      if (
        (input.failOnBreaking && breakingCount > 0) ||
        (input.failOnWarning && warningCount > 0) ||
        suitesFailed > 0
      ) {
        decision = 'FAIL';
      } else if (warningCount > 0) {
        decision = 'WARN';
      }

      const summary: CiCheckSummary = {
        totalChanges: findings.length,
        breakingCount,
        warningCount,
        infoCount,
        impactedConsumersCount: impactedConsumers.length,
        suitesEvaluated: suiteResults.length,
        suitesFailed,
        ...(input.gitContext?.repository ? { repository: input.gitContext.repository } : {}),
      };

      const checkRun = await repository.createCiCheckRun({
        projectId,
        apiServiceId: input.apiServiceId,
        apiKeyId: keyId,
        baseVersionTag: baseline.versionTag,
        decision,
        branch: input.gitContext?.branch ?? null,
        commitSha: input.gitContext?.commitSha ?? null,
        pullRequestNumber: input.gitContext?.pullRequestNumber ?? null,
        summary,
      });

      if (onCiEvent) {
        if (breakingCount > 0) {
          await onCiEvent(projectId, 'BREAKING_CHANGE', {
            checkRunId: checkRun.id,
            apiServiceId: input.apiServiceId,
            baseVersionTag: baseline.versionTag,
            breakingCount,
            impactedConsumersCount: impactedConsumers.length,
            gitContext: input.gitContext ?? null,
          }).catch((err: unknown) => {
            logCiEventDispatchError(projectId, 'BREAKING_CHANGE', checkRun.id, err);
          });
        }

        if (suitesFailed > 0) {
          await onCiEvent(projectId, 'COMPATIBILITY_FAILED', {
            checkRunId: checkRun.id,
            apiServiceId: input.apiServiceId,
            suitesFailed,
            gitContext: input.gitContext ?? null,
          }).catch((err: unknown) => {
            logCiEventDispatchError(projectId, 'COMPATIBILITY_FAILED', checkRun.id, err);
          });
        }
      }

      return {
        decision,
        checkRunId: checkRun.id,
        baseVersionTag: baseline.versionTag,
        summary,
        findings,
        impactedConsumers,
        suiteResults,
      };
    },

    async listCiCheckRuns(userId, projectId, apiId): Promise<CiCheckRunRecord[]> {
      await ensureProjectAccess(userId, projectId);
      const apiInProject = await repository.apiBelongsToProject(apiId, projectId);
      if (!apiInProject) {
        throw new AppError('API service not found', 404, 'API_NOT_FOUND');
      }

      const runs = await repository.findCiCheckRunsByApi(projectId, apiId);
      return [...runs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
  };
}
