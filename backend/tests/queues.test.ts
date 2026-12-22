import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import {
  ChangesRepository,
  ComparisonResult,
  createChangesService,
  DiffComparisonRecord,
  ImpactFindingRecord,
} from '../src/modules/changes/changes.service';
import {
  CompatibilityRepository,
  CompatibilityRunRecord,
  CompatibilitySuiteRecord,
  createCompatibilityService,
} from '../src/modules/compatibility/compatibility.service';
import { ApiVersionRecord } from '../src/modules/specifications/specifications.service';
import {
  createQueueClient,
  DEFAULT_BULLMQ_JOB_OPTIONS,
  parseRedisConnectionOptions,
  QueueLike,
} from '../src/queues/queue.client';
import {
  COMPATIBILITY_RUN_JOB_NAME,
  CompatibilityRunJobData,
  DIFF_COMPARISON_JOB_NAME,
  DiffComparisonJobData,
} from '../src/queues/queue.types';
import { signAccessToken } from '../src/utils/jwt';
import {
  CompatibilityJobRepository,
  processCompatibilityRunJob,
} from '../../workers/src/processors/compatibility.processor';
import {
  DiffJobRepository,
  processDiffComparisonJob,
} from '../../workers/src/processors/diff.processor';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

const SPEC_V1_YAML = `
openapi: 3.0.3
info:
  title: Orders API
  version: 1.0.0
paths:
  /orders:
    get:
      responses:
        "200":
          description: OK
`;

const SPEC_V2_YAML = `
openapi: 3.0.3
info:
  title: Orders API
  version: 2.0.0
paths:
  /orders:
    post:
      responses:
        "201":
          description: Created
`;

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(() => ({
    add: vi.fn().mockResolvedValue({ id: 'mock-job-id' }),
    close: vi.fn().mockResolvedValue(undefined),
  })),
  Worker: vi.fn().mockImplementation(() => ({
    on: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  })),
}));

describe('BullMQ Queue Client', () => {
  it('parses redis:// and rediss:// connection URLs accurately', () => {
    expect(parseRedisConnectionOptions('redis://localhost:6379')).toEqual({
      host: 'localhost',
      port: 6379,
      maxRetriesPerRequest: null,
    });

    expect(parseRedisConnectionOptions('rediss://user:secret@cache.example.com:6380/2')).toEqual({
      host: 'cache.example.com',
      port: 6380,
      username: 'user',
      password: 'secret',
      db: 2,
      tls: {},
      maxRetriesPerRequest: null,
    });
  });

  it('enqueues jobs with exponential backoff retry options and closes queues cleanly', async () => {
    const addedDiffJobs: Array<{ name: string; data: DiffComparisonJobData; opts: unknown }> = [];
    const addedCompatibilityJobs: Array<{
      name: string;
      data: CompatibilityRunJobData;
      opts: unknown;
    }> = [];
    let closedCount = 0;

    const mockDiffQueue: QueueLike<DiffComparisonJobData> = {
      async add(name, data, opts) {
        addedDiffJobs.push({ name, data, opts });
      },
      async close() {
        closedCount += 1;
      },
    };

    const mockCompatibilityQueue: QueueLike<CompatibilityRunJobData> = {
      async add(name, data, opts) {
        addedCompatibilityJobs.push({ name, data, opts });
      },
      async close() {
        closedCount += 1;
      },
    };

    const queueClient = createQueueClient({
      enabled: true,
      redisUrl: 'redis://localhost:6379',
      createDiffQueue: () => mockDiffQueue,
      createCompatibilityQueue: () => mockCompatibilityQueue,
    });

    expect(queueClient.isEnabled()).toBe(true);

    const diffPayload: DiffComparisonJobData = {
      comparisonId: crypto.randomUUID(),
      apiServiceId: crypto.randomUUID(),
      baseVersionId: crypto.randomUUID(),
      targetVersionId: crypto.randomUUID(),
      userId: crypto.randomUUID(),
    };
    await queueClient.enqueueDiffComparisonJob(diffPayload);

    expect(addedDiffJobs).toHaveLength(1);
    expect(addedDiffJobs[0]).toEqual({
      name: DIFF_COMPARISON_JOB_NAME,
      data: diffPayload,
      opts: DEFAULT_BULLMQ_JOB_OPTIONS,
    });

    const compatPayload: CompatibilityRunJobData = {
      runId: crypto.randomUUID(),
      suiteId: crypto.randomUUID(),
      apiServiceId: crypto.randomUUID(),
      apiVersionId: crypto.randomUUID(),
      comparisonId: null,
      userId: crypto.randomUUID(),
    };
    await queueClient.enqueueCompatibilityRunJob(compatPayload);

    expect(addedCompatibilityJobs).toHaveLength(1);
    expect(addedCompatibilityJobs[0]).toEqual({
      name: COMPATIBILITY_RUN_JOB_NAME,
      data: compatPayload,
      opts: DEFAULT_BULLMQ_JOB_OPTIONS,
    });

    await queueClient.closeQueues();
    expect(closedCount).toBe(2);
  });

  it('throws 503 WORKERS_DISABLED when enqueueing while background workers are disabled', async () => {
    const disabledClient = createQueueClient({
      enabled: false,
      redisUrl: 'redis://localhost:6379',
    });

    expect(disabledClient.isEnabled()).toBe(false);
    await expect(
      disabledClient.enqueueDiffComparisonJob({
        comparisonId: crypto.randomUUID(),
        apiServiceId: crypto.randomUUID(),
        baseVersionId: crypto.randomUUID(),
        targetVersionId: crypto.randomUUID(),
        userId: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'WORKERS_DISABLED',
    });
  });
});

describe('Async 202 Accepted API Endpoints (changes & compatibility)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userId = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const apiId = crypto.randomUUID();
  const version1Id = crypto.randomUUID();
  const version2Id = crypto.randomUUID();
  const suiteId = crypto.randomUUID();

  let token = '';

  const versions: ApiVersionRecord[] = [
    {
      id: version1Id,
      apiServiceId: apiId,
      versionTag: 'v1.0.0',
      specFormat: 'YAML',
      rawSpecContent: SPEC_V1_YAML,
      specHash: 'a'.repeat(64),
      createdAt: new Date(),
    },
    {
      id: version2Id,
      apiServiceId: apiId,
      versionTag: 'v2.0.0',
      specFormat: 'YAML',
      rawSpecContent: SPEC_V2_YAML,
      specHash: 'b'.repeat(64),
      createdAt: new Date(),
    },
  ];

  beforeAll(() => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.JWT_EXPIRES_IN = '1h';
    resetEnvCache();

    token = signAccessToken({ sub: userId, email: 'worker-test@example.com' });
  });

  afterAll(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }

    if (originalJwtExpiresIn === undefined) {
      delete process.env.JWT_EXPIRES_IN;
    } else {
      process.env.JWT_EXPIRES_IN = originalJwtExpiresIn;
    }

    resetEnvCache();
  });

  function createChangesTestRepo(): ChangesRepository {
    const comparisons: DiffComparisonRecord[] = [];
    const findings: ImpactFindingRecord[] = [];

    return {
      async projectBelongsToUser(pId, uId) {
        return pId === projectId && uId === userId;
      },
      async apiBelongsToProject(aId, pId) {
        return aId === apiId && pId === projectId;
      },
      async findVersionByIdAndApi(vId, aId) {
        return versions.find((v) => v.id === vId && v.apiServiceId === aId) ?? null;
      },
      async saveCompletedComparison(data): Promise<ComparisonResult> {
        const comp: DiffComparisonRecord = {
          id: crypto.randomUUID(),
          apiServiceId: data.apiServiceId,
          baseVersionId: data.baseVersionId,
          targetVersionId: data.targetVersionId,
          status: 'COMPLETED',
          summaryJson: data.summary,
          createdAt: new Date(),
        };
        comparisons.push(comp);
        return { comparison: comp, findings };
      },
      async createPendingComparison(data): Promise<DiffComparisonRecord> {
        const comp: DiffComparisonRecord = {
          id: crypto.randomUUID(),
          apiServiceId: data.apiServiceId,
          baseVersionId: data.baseVersionId,
          targetVersionId: data.targetVersionId,
          status: 'PENDING',
          summaryJson: null,
          createdAt: new Date(),
        };
        comparisons.push(comp);
        return comp;
      },
      async markComparisonFailed(comparisonId) {
        const found = comparisons.find((c) => c.id === comparisonId);
        if (found) {
          found.status = 'FAILED';
        }
      },
      async findAllComparisonsByApi() {
        return comparisons;
      },
      async findComparisonByIdAndApi() {
        return null;
      },
    };
  }

  function createCompatibilityTestRepo(): CompatibilityRepository {
    const suite: CompatibilitySuiteRecord = {
      id: suiteId,
      apiServiceId: apiId,
      name: 'Orders Contract',
      description: null,
      consumerServiceId: null,
      rulesJson: {
        failOnBreaking: true,
        failOnWarning: false,
        requiredEndpoints: [{ httpMethod: 'GET', endpointPath: '/orders' }],
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const runs: CompatibilityRunRecord[] = [];

    return {
      async projectBelongsToUser(pId, uId) {
        return pId === projectId && uId === userId;
      },
      async apiBelongsToProject(aId, pId) {
        return aId === apiId && pId === projectId;
      },
      async consumerBelongsToProject() {
        return false;
      },
      async findSuiteByNameAndApi() {
        return null;
      },
      async createSuite() {
        return suite;
      },
      async findAllSuitesByApi() {
        return [suite];
      },
      async findSuiteByIdAndApi(sId, aId) {
        return sId === suiteId && aId === apiId ? suite : null;
      },
      async deleteSuite() { },
      async findVersionByIdAndApi(vId, aId) {
        return versions.find((v) => v.id === vId && v.apiServiceId === aId) ?? null;
      },
      async findComparisonWithFindings() {
        return null;
      },
      async findConsumerSubscriptionsForApi() {
        return [];
      },
      async createRun(data) {
        const run: CompatibilityRunRecord = {
          id: crypto.randomUUID(),
          suiteId: data.suiteId,
          apiServiceId: data.apiServiceId,
          apiVersionId: data.apiVersionId,
          comparisonId: data.comparisonId,
          status: data.status,
          summaryJson: data.summary,
          resultsJson: data.results,
          executedAt: new Date(),
        };
        runs.push(run);
        return run;
      },
      async createPendingRun(data) {
        const run: CompatibilityRunRecord = {
          id: crypto.randomUUID(),
          suiteId: data.suiteId,
          apiServiceId: data.apiServiceId,
          apiVersionId: data.apiVersionId,
          comparisonId: data.comparisonId,
          status: 'PENDING',
          summaryJson: { queued: true },
          resultsJson: { checks: [] },
          executedAt: new Date(),
        };
        runs.push(run);
        return run;
      },
      async markRunError(runId) {
        const found = runs.find((r) => r.id === runId);
        if (found) {
          found.status = 'ERROR';
        }
      },
      async findAllRunsBySuite() {
        return runs;
      },
      async findRunByIdAndSuite() {
        return null;
      },
    };
  }

  it('returns 202 Accepted when async=true and queues diff + compatibility jobs', async () => {
    const enqueuedDiffs: DiffComparisonJobData[] = [];
    const enqueuedRuns: CompatibilityRunJobData[] = [];

    const enabledQueueClient = createQueueClient({
      enabled: true,
      redisUrl: 'redis://localhost:6379',
      createDiffQueue: () => ({
        async add(_name, data) {
          enqueuedDiffs.push(data);
        },
        async close() { },
      }),
      createCompatibilityQueue: () => ({
        async add(_name, data) {
          enqueuedRuns.push(data);
        },
        async close() { },
      }),
    });

    const app = createApp({
      changesService: createChangesService({
        changesRepository: createChangesTestRepo(),
        queueClient: enabledQueueClient,
      }),
      compatibilityService: createCompatibilityService({
        compatibilityRepository: createCompatibilityTestRepo(),
        queueClient: enabledQueueClient,
      }),
    });

    const diffRes = await request(app)
      .post(`/api/v1/projects/${projectId}/apis/${apiId}/changes?async=true`)
      .set('Authorization', `Bearer ${token}`)
      .send({ baseVersionId: version1Id, targetVersionId: version2Id });

    expect(diffRes.status).toBe(202);
    expect(diffRes.body.queued).toBe(true);
    expect(diffRes.body.comparison.status).toBe('PENDING');
    expect(enqueuedDiffs).toHaveLength(1);
    expect(enqueuedDiffs[0].comparisonId).toBe(diffRes.body.comparison.id);

    const compatRes = await request(app)
      .post(
        `/api/v1/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}/runs?async=true`
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ apiVersionId: version1Id });

    expect(compatRes.status).toBe(202);
    expect(compatRes.body.queued).toBe(true);
    expect(compatRes.body.run.status).toBe('PENDING');
    expect(enqueuedRuns).toHaveLength(1);
    expect(enqueuedRuns[0].runId).toBe(compatRes.body.run.id);
  });

  it('returns 503 Service Unavailable when async=true is requested while workers are disabled', async () => {
    const disabledQueueClient = createQueueClient({
      enabled: false,
    });

    const app = createApp({
      changesService: createChangesService({
        changesRepository: createChangesTestRepo(),
        queueClient: disabledQueueClient,
      }),
      compatibilityService: createCompatibilityService({
        compatibilityRepository: createCompatibilityTestRepo(),
        queueClient: disabledQueueClient,
      }),
    });

    const diffRes = await request(app)
      .post(`/api/v1/projects/${projectId}/apis/${apiId}/changes?async=true`)
      .set('Authorization', `Bearer ${token}`)
      .send({ baseVersionId: version1Id, targetVersionId: version2Id });

    expect(diffRes.status).toBe(503);
    expect(diffRes.body.error.code).toBe('WORKERS_DISABLED');

    const compatRes = await request(app)
      .post(
        `/api/v1/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}/runs?async=true`
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ apiVersionId: version1Id });

    expect(compatRes.status).toBe(503);
    expect(compatRes.body.error.code).toBe('WORKERS_DISABLED');
  });
});

describe('Worker Job Processors (PENDING -> RUNNING -> COMPLETED / FAILED)', () => {
  it('transitions DiffComparison PENDING -> RUNNING -> COMPLETED and stores findings', async () => {
    const transitions: string[] = [];
    let savedFindingsCount = 0;

    const repo: DiffJobRepository = {
      async markRunning() {
        transitions.push('RUNNING');
      },
      async findVersions() {
        return {
          baseVersion: { id: 'v1', specFormat: 'YAML', rawSpecContent: SPEC_V1_YAML },
          targetVersion: { id: 'v2', specFormat: 'YAML', rawSpecContent: SPEC_V2_YAML },
        };
      },
      async saveCompleted(_id, _summary, findings) {
        transitions.push('COMPLETED');
        savedFindingsCount = findings.length;
      },
      async markFailed() {
        transitions.push('FAILED');
      },
    };

    const summary = await processDiffComparisonJob(
      {
        comparisonId: 'comp-1',
        apiServiceId: 'api-1',
        baseVersionId: 'v1',
        targetVersionId: 'v2',
        userId: 'user-1',
      },
      {
        repository: repo,
        oasdiffRunner: {
          async runDiff() {
            return [
              {
                changeType: 'api-path-removed',
                severity: 'BREAKING',
                endpointPath: '/orders',
                httpMethod: 'GET',
                description: 'GET /orders removed',
              },
            ];
          },
        },
      }
    );

    expect(transitions).toEqual(['RUNNING', 'COMPLETED']);
    expect(savedFindingsCount).toBe(1);
    expect(summary).toEqual({
      totalChanges: 1,
      breakingCount: 1,
      warningCount: 0,
      infoCount: 0,
      hasBreakingChanges: true,
    });
  });

  it('transitions DiffComparison PENDING -> RUNNING -> FAILED when oasdiff errors', async () => {
    const transitions: string[] = [];
    let recordedError = '';

    const repo: DiffJobRepository = {
      async markRunning() {
        transitions.push('RUNNING');
      },
      async findVersions() {
        return {
          baseVersion: { id: 'v1', specFormat: 'YAML', rawSpecContent: SPEC_V1_YAML },
          targetVersion: { id: 'v2', specFormat: 'YAML', rawSpecContent: SPEC_V2_YAML },
        };
      },
      async saveCompleted() {
        transitions.push('COMPLETED');
      },
      async markFailed(_id, message) {
        transitions.push('FAILED');
        recordedError = message;
      },
    };

    await expect(
      processDiffComparisonJob(
        {
          comparisonId: 'comp-2',
          apiServiceId: 'api-1',
          baseVersionId: 'v1',
          targetVersionId: 'v2',
          userId: 'user-1',
        },
        {
          repository: repo,
          oasdiffRunner: {
            async runDiff() {
              throw new Error('oasdiff timed out');
            },
          },
        }
      )
    ).rejects.toThrow('oasdiff timed out');

    expect(transitions).toEqual(['RUNNING', 'FAILED']);
    expect(recordedError).toBe('oasdiff timed out');
  });

  it('transitions CompatibilityRun PENDING -> RUNNING -> PASSED / FAILED / ERROR', async () => {
    const transitions: string[] = [];

    const repo: CompatibilityJobRepository = {
      async markRunning() {
        transitions.push('RUNNING');
      },
      async findSuite() {
        return {
          id: 'suite-1',
          consumerServiceId: null,
          rulesJson: {
            failOnBreaking: true,
            failOnWarning: false,
            requiredEndpoints: [
              { httpMethod: 'GET', endpointPath: '/orders', expectedStatusCodes: [200] },
            ],
          },
        };
      },
      async findVersion() {
        return {
          id: 'v1',
          versionTag: 'v1.0.0',
          specFormat: 'YAML',
          rawSpecContent: SPEC_V1_YAML,
        };
      },
      async findComparisonFindings() {
        return null;
      },
      async findConsumerSubscriptions() {
        return [];
      },
      async saveCompletedRun(_id, status) {
        transitions.push(status);
      },
      async markError() {
        transitions.push('ERROR');
      },
    };

    const result = await processCompatibilityRunJob(
      {
        runId: 'run-1',
        suiteId: 'suite-1',
        apiServiceId: 'api-1',
        apiVersionId: 'v1',
        comparisonId: null,
        userId: 'user-1',
      },
      { repository: repo }
    );

    expect(transitions).toEqual(['RUNNING', 'PASSED']);
    expect(result.status).toBe('PASSED');
  });
});
