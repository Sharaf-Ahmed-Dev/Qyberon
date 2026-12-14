import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { ComparisonResult } from '../src/modules/changes/changes.service';
import {
  CompatibilityRepository,
  CompatibilityRunRecord,
  CompatibilitySuiteRecord,
  ConsumerEndpointSubscription,
  createCompatibilityService,
} from '../src/modules/compatibility/compatibility.service';
import { ApiVersionRecord } from '../src/modules/specifications/specifications.service';
import { signAccessToken } from '../src/utils/jwt';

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
    post:
      responses:
        "201":
          description: Created
        "400":
          description: Bad Request
`;

const SPEC_V2_MISSING_POST_YAML = `
openapi: 3.0.3
info:
  title: Orders API
  version: 2.0.0
paths:
  /orders:
    get:
      responses:
        "200":
          description: OK
`;

interface OwnedApiRef {
  projectId: string;
  ownerId: string;
  apiId: string;
}

interface OwnedConsumerRef {
  consumerId: string;
  projectId: string;
  subscriptionsByApi: Record<string, ConsumerEndpointSubscription[]>;
}

// A simple in-memory store that acts like a database for projects, APIs, consumers, versions, comparisons, suites, and test runs.
function createInMemoryCompatibilityRepository(options: {
  ownedApis: OwnedApiRef[];
  consumers: OwnedConsumerRef[];
  versions: ApiVersionRecord[];
  comparisons: ComparisonResult[];
}): CompatibilityRepository {
  const suites: CompatibilitySuiteRecord[] = [];
  const runs: CompatibilityRunRecord[] = [];

  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return options.ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      return options.ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async consumerBelongsToProject(consumerId: string, projectId: string): Promise<boolean> {
      return options.consumers.some(
        (item) => item.consumerId === consumerId && item.projectId === projectId
      );
    },
    async findSuiteByNameAndApi(
      apiServiceId: string,
      name: string
    ): Promise<CompatibilitySuiteRecord | null> {
      return suites.find((s) => s.apiServiceId === apiServiceId && s.name === name) ?? null;
    },
    async createSuite(data): Promise<CompatibilitySuiteRecord> {
      const now = new Date();
      const created: CompatibilitySuiteRecord = {
        id: crypto.randomUUID(),
        apiServiceId: data.apiServiceId,
        name: data.name,
        description: data.description,
        consumerServiceId: data.consumerServiceId,
        rulesJson: data.rules,
        createdAt: now,
        updatedAt: now,
      };
      suites.push(created);
      return created;
    },
    async findAllSuitesByApi(apiServiceId: string): Promise<CompatibilitySuiteRecord[]> {
      return suites.filter((s) => s.apiServiceId === apiServiceId);
    },
    async findSuiteByIdAndApi(
      suiteId: string,
      apiServiceId: string
    ): Promise<CompatibilitySuiteRecord | null> {
      return suites.find((s) => s.id === suiteId && s.apiServiceId === apiServiceId) ?? null;
    },
    async deleteSuite(suiteId: string): Promise<void> {
      const index = suites.findIndex((s) => s.id === suiteId);
      if (index !== -1) {
        suites.splice(index, 1);
      }
      for (let i = runs.length - 1; i >= 0; i -= 1) {
        if (runs[i].suiteId === suiteId) {
          runs.splice(i, 1);
        }
      }
    },
    async findVersionByIdAndApi(
      versionId: string,
      apiServiceId: string
    ): Promise<ApiVersionRecord | null> {
      return (
        options.versions.find(
          (v) => v.id === versionId && v.apiServiceId === apiServiceId
        ) ?? null
      );
    },
    async findComparisonWithFindings(
      comparisonId: string,
      apiServiceId: string
    ): Promise<ComparisonResult | null> {
      return (
        options.comparisons.find(
          (c) =>
            c.comparison.id === comparisonId && c.comparison.apiServiceId === apiServiceId
        ) ?? null
      );
    },
    async findConsumerSubscriptionsForApi(
      consumerServiceId: string,
      apiServiceId: string
    ): Promise<ConsumerEndpointSubscription[]> {
      const consumer = options.consumers.find((c) => c.consumerId === consumerServiceId);
      return consumer?.subscriptionsByApi[apiServiceId] ?? [];
    },
    async createRun(data): Promise<CompatibilityRunRecord> {
      const created: CompatibilityRunRecord = {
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
      runs.push(created);
      return created;
    },
    async findAllRunsBySuite(
      suiteId: string,
      apiServiceId: string
    ): Promise<CompatibilityRunRecord[]> {
      return runs.filter((r) => r.suiteId === suiteId && r.apiServiceId === apiServiceId);
    },
    async findRunByIdAndSuite(
      runId: string,
      suiteId: string,
      apiServiceId: string
    ): Promise<CompatibilityRunRecord | null> {
      return (
        runs.find(
          (r) => r.id === runId && r.suiteId === suiteId && r.apiServiceId === apiServiceId
        ) ?? null
      );
    },
  };
}

describe('Compatibility routes (/api/v1/projects/:projectId/apis/:apiId/compatibility)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const projectBId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();
  const consumerAId = crypto.randomUUID();
  const consumerOtherProjectId = crypto.randomUUID();

  const version1Id = crypto.randomUUID();
  const version2Id = crypto.randomUUID();
  const comparisonId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();

  const versions: ApiVersionRecord[] = [
    {
      id: version1Id,
      apiServiceId: apiAId,
      versionTag: 'v1.0.0',
      specFormat: 'YAML',
      rawSpecContent: SPEC_V1_YAML,
      specHash: 'a'.repeat(64),
      createdAt: new Date('2026-01-01T10:00:00.000Z'),
    },
    {
      id: version2Id,
      apiServiceId: apiAId,
      versionTag: 'v2.0.0',
      specFormat: 'YAML',
      rawSpecContent: SPEC_V2_MISSING_POST_YAML,
      specHash: 'b'.repeat(64),
      createdAt: new Date('2026-01-02T10:00:00.000Z'),
    },
  ];

  const comparisons: ComparisonResult[] = [
    {
      comparison: {
        id: comparisonId,
        apiServiceId: apiAId,
        baseVersionId: version1Id,
        targetVersionId: version2Id,
        status: 'COMPLETED',
        summaryJson: {
          totalChanges: 2,
          breakingCount: 1,
          warningCount: 1,
          infoCount: 0,
          hasBreakingChanges: true,
        },
        createdAt: new Date(),
      },
      findings: [
        {
          id: crypto.randomUUID(),
          comparisonId,
          severity: 'BREAKING',
          changeType: 'api-path-removed',
          endpointPath: '/orders',
          httpMethod: 'POST',
          description: 'POST /orders was removed',
          createdAt: new Date(),
        },
        {
          id: crypto.randomUUID(),
          comparisonId,
          severity: 'WARNING',
          changeType: 'request-parameter-deprecated',
          endpointPath: '/orders',
          httpMethod: 'GET',
          description: 'Query parameter deprecated on GET /orders',
          createdAt: new Date(),
        },
      ],
    },
  ];

  beforeAll(() => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.JWT_EXPIRES_IN = '1h';
    resetEnvCache();

    userAToken = signAccessToken({ sub: userAId, email: 'usera@example.com' });
    userBToken = signAccessToken({ sub: userBId, email: 'userb@example.com' });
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

  beforeEach(() => {
    const compatibilityService = createCompatibilityService({
      compatibilityRepository: createInMemoryCompatibilityRepository({
        ownedApis: [{ projectId: projectAId, ownerId: userAId, apiId: apiAId }],
        consumers: [
          {
            consumerId: consumerAId,
            projectId: projectAId,
            subscriptionsByApi: {
              // Consumer A only uses GET /orders. It is affected by the WARNING, but not by the removed POST /orders endpoint.
              [apiAId]: [{ httpMethod: 'GET', endpointPath: '/orders' }],
            },
          },
          {
            consumerId: consumerOtherProjectId,
            projectId: projectBId,
            subscriptionsByApi: {},
          },
        ],
        versions,
        comparisons,
      }),
    });
    app = createApp({ compatibilityService });
  });

  it('creates, lists, fetches, and deletes compatibility suites, rejecting duplicate names (409)', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Core Orders Contract',
        description: 'Ensures critical endpoints stay compatible',
        rules: {
          failOnBreaking: true,
          failOnWarning: false,
          requiredEndpoints: [
            { httpMethod: 'get', endpointPath: '/orders/', expectedStatusCodes: [200] },
          ],
        },
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.suite).toMatchObject({
      apiServiceId: apiAId,
      name: 'Core Orders Contract',
      rulesJson: {
        failOnBreaking: true,
        failOnWarning: false,
        requiredEndpoints: [
          { httpMethod: 'GET', endpointPath: '/orders', expectedStatusCodes: [200] },
        ],
      },
    });
    const suiteId = createRes.body.suite.id as string;

    const duplicate = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Core Orders Contract' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('SUITE_NAME_CONFLICT');

    const listRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.suites).toHaveLength(1);

    const getRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.suite.id).toBe(suiteId);

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteRes.status).toBe(204);

    const getAfterDelete = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getAfterDelete.status).toBe(404);
  });

  it('verifies required endpoints + status codes (PASSED vs FAILED) and stores run history', async () => {
    const suiteRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Orders Contract Suite',
        rules: {
          failOnBreaking: true,
          failOnWarning: false,
          requiredEndpoints: [
            { httpMethod: 'GET', endpointPath: '/orders', expectedStatusCodes: [200] },
            { httpMethod: 'POST', endpointPath: '/orders', expectedStatusCodes: [201] },
          ],
        },
      });
    const suiteId = suiteRes.body.suite.id as string;

    // Version 1.0.0 has both GET /orders (200) and POST /orders (201), so the test PASSES.
    const passRunRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}/runs`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ apiVersionId: version1Id });

    expect(passRunRes.status).toBe(201);
    expect(passRunRes.body.run.status).toBe('PASSED');
    expect(passRunRes.body.run.summaryJson).toMatchObject({
      totalChecks: 2,
      passedChecks: 2,
      failedChecks: 0,
    });

    // Version 2.0.0 does not have POST /orders, so the test FAILS.
    const failRunRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}/runs`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ apiVersionId: version2Id });

    expect(failRunRes.status).toBe(201);
    expect(failRunRes.body.run.status).toBe('FAILED');
    expect(failRunRes.body.run.summaryJson).toMatchObject({
      totalChecks: 2,
      passedChecks: 1,
      failedChecks: 1,
    });
    const failRunId = failRunRes.body.run.id as string;

    const listRuns = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}/runs`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRuns.status).toBe(200);
    expect(listRuns.body.runs).toHaveLength(2);

    const getRun = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${suiteId}/runs/${failRunId}`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getRun.status).toBe(200);
    expect(getRun.body.run.id).toBe(failRunId);
  });

  it('evaluates breaking-change policies globally and per-consumer scope', async () => {
    // The global suite fails because POST /orders was removed in the comparison.
    const globalSuite = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Global Policy',
        rules: { failOnBreaking: true, failOnWarning: false, requiredEndpoints: [] },
      });

    const globalRun = await request(app)
      .post(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${globalSuite.body.suite.id}/runs`
      )
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ apiVersionId: version2Id, comparisonId });

    expect(globalRun.status).toBe(201);
    expect(globalRun.body.run.status).toBe('FAILED');
    expect(globalRun.body.run.summaryJson.breakingFindingsCount).toBe(1);

    // Consumer A only uses GET /orders, so the test PASSES because failOnWarning is false.
    const consumerSuite = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Consumer A Policy',
        consumerServiceId: consumerAId,
        rules: { failOnBreaking: true, failOnWarning: false, requiredEndpoints: [] },
      });

    const consumerPassRun = await request(app)
      .post(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${consumerSuite.body.suite.id}/runs`
      )
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ apiVersionId: version2Id, comparisonId });

    expect(consumerPassRun.status).toBe(201);
    expect(consumerPassRun.body.run.status).toBe('PASSED');
    expect(consumerPassRun.body.run.summaryJson).toMatchObject({
      consumerScoped: true,
      evaluatedFindingsCount: 1,
      breakingFindingsCount: 0,
      warningFindingsCount: 1,
    });

    // strict consumer suite FAILS because GET /orders has a WARNING and failOnWarning is true.
    const strictConsumerSuite = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Strict Consumer A Policy',
        consumerServiceId: consumerAId,
        rules: { failOnBreaking: true, failOnWarning: true, requiredEndpoints: [] },
      });

    const consumerFailRun = await request(app)
      .post(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites/${strictConsumerSuite.body.suite.id}/runs`
      )
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ apiVersionId: version2Id, comparisonId });

    expect(consumerFailRun.status).toBe(201);
    expect(consumerFailRun.body.run.status).toBe('FAILED');
  });

  it('rejects invalid payloads (400), cross-project consumers (404), unauthenticated (401), and cross-user access (404)', async () => {
    const badBody = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'X',
        rules: {
          requiredEndpoints: [{ httpMethod: 'INVALID', endpointPath: 'orders' }],
        },
      });
    expect(badBody.status).toBe(400);
    expect(badBody.body.error.code).toBe('VALIDATION_ERROR');

    const crossProjectConsumer = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Bad Consumer Link',
        consumerServiceId: consumerOtherProjectId,
      });
    expect(crossProjectConsumer.status).toBe(404);
    expect(crossProjectConsumer.body.error.code).toBe('CONSUMER_NOT_FOUND');

    const unauth = await request(app).get(
      `/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`
    );
    expect(unauth.status).toBe(401);

    const crossUser = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/compatibility/suites`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
