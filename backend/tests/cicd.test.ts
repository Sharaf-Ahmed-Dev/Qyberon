import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { OasdiffRunner, RawOasdiffFinding } from '../src/modules/changes/oasdiff.runner';
import {
  CiCheckRunRecord,
  CicdRepository,
  createCicdService,
  hashApiKey,
  ProjectApiKeyRecord,
} from '../src/modules/cicd/cicd.service';
import { CompatibilitySuiteRecord } from '../src/modules/compatibility/compatibility.service';
import { ApiSubscriptionRecord } from '../src/modules/impact/impact.service';
import { ApiVersionRecord } from '../src/modules/specifications/specifications.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

const BASELINE_SPEC_YAML = `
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
    delete:
      responses:
        "204":
          description: Deleted
`;

const CANDIDATE_SPEC_YAML = `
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

function createInMemoryCicdRepository(options: {
  ownedApis: OwnedApiRef[];
  versions: ApiVersionRecord[];
  subscriptionsByApi: Record<string, ApiSubscriptionRecord[]>;
  suitesByApi: Record<string, CompatibilitySuiteRecord[]>;
}): { repo: CicdRepository; keys: ProjectApiKeyRecord[] } {
  const keys: ProjectApiKeyRecord[] = [];
  const runs: CiCheckRunRecord[] = [];

  const repo: CicdRepository = {
    async projectBelongsToUser(projectId, userId) {
      return options.ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId, projectId) {
      return options.ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async findKeyByNameAndProject(projectId, name) {
      return keys.find((k) => k.projectId === projectId && k.name === name) ?? null;
    },
    async createApiKey(data) {
      const record: ProjectApiKeyRecord = {
        id: crypto.randomUUID(),
        projectId: data.projectId,
        name: data.name,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        lastUsedAt: null,
        expiresAt: data.expiresAt,
        revokedAt: null,
        createdAt: new Date(),
      };
      keys.push(record);
      return record;
    },
    async findAllKeysByProject(projectId) {
      return keys.filter((k) => k.projectId === projectId);
    },
    async findKeyByIdAndProject(keyId, projectId) {
      return keys.find((k) => k.id === keyId && k.projectId === projectId) ?? null;
    },
    async revokeApiKey(keyId, revokedAt) {
      const found = keys.find((k) => k.id === keyId);
      if (found) {
        found.revokedAt = revokedAt;
      }
    },
    async findKeyByHash(keyHash) {
      return keys.find((k) => k.keyHash === keyHash) ?? null;
    },
    async touchKeyLastUsed(keyId, lastUsedAt) {
      const found = keys.find((k) => k.id === keyId);
      if (found) {
        found.lastUsedAt = lastUsedAt;
      }
    },
    async findLatestVersionByApi(apiServiceId) {
      const matching = options.versions
        .filter((v) => v.apiServiceId === apiServiceId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return matching[0] ?? null;
    },
    async findVersionByTagAndApi(apiServiceId, versionTag) {
      return (
        options.versions.find(
          (v) => v.apiServiceId === apiServiceId && v.versionTag === versionTag
        ) ?? null
      );
    },
    async findApiSubscriptions(apiServiceId) {
      return options.subscriptionsByApi[apiServiceId] ?? [];
    },
    async findCompatibilitySuitesByApi(apiServiceId) {
      return options.suitesByApi[apiServiceId] ?? [];
    },
    async createCiCheckRun(data) {
      const run: CiCheckRunRecord = {
        id: crypto.randomUUID(),
        projectId: data.projectId,
        apiServiceId: data.apiServiceId,
        apiKeyId: data.apiKeyId,
        baseVersionTag: data.baseVersionTag,
        decision: data.decision,
        branch: data.branch,
        commitSha: data.commitSha,
        pullRequestNumber: data.pullRequestNumber,
        summaryJson: data.summary,
        createdAt: new Date(),
      };
      runs.push(run);
      return run;
    },
    async findCiCheckRunsByApi(projectId, apiServiceId) {
      return runs.filter((r) => r.projectId === projectId && r.apiServiceId === apiServiceId);
    },
  };

  return { repo, keys };
}

describe('CI/CD API Keys & Gate Check (/api/v1/projects/:projectId/cicd & /api/v1/cicd/check)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const projectBId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();
  const apiNoBaselineId = crypto.randomUUID();
  const apiBId = crypto.randomUUID();
  const consumerId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();
  let keysStore: ProjectApiKeyRecord[] = [];
  let mockFindings: RawOasdiffFinding[] = [];
  let firedEvents: Array<{ projectId: string; eventType: string; payload: Record<string, unknown> }> =
    [];

  const baselineVersion: ApiVersionRecord = {
    id: crypto.randomUUID(),
    apiServiceId: apiAId,
    versionTag: 'v1.0.0',
    specFormat: 'YAML',
    rawSpecContent: BASELINE_SPEC_YAML,
    specHash: 'a'.repeat(64),
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
  };

  const suitesForApiA: CompatibilitySuiteRecord[] = [
    {
      id: crypto.randomUUID(),
      apiServiceId: apiAId,
      name: 'Core Orders Contract',
      description: null,
      consumerServiceId: null,
      rulesJson: {
        failOnBreaking: true,
        failOnWarning: false,
        requiredEndpoints: [
          { httpMethod: 'GET', endpointPath: '/orders', expectedStatusCodes: [200] },
        ],
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const subscriptionsForApiA: ApiSubscriptionRecord[] = [
    {
      dependencyId: crypto.randomUUID(),
      consumerServiceId: consumerId,
      consumerName: 'Checkout App',
      ownerTeam: 'Checkout Team',
      contactEmail: 'checkout@example.com',
      httpMethod: 'DELETE',
      endpointPath: '/orders',
      notes: 'Cancels orders',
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
    mockFindings = [];
    firedEvents = [];

    const { repo, keys } = createInMemoryCicdRepository({
      ownedApis: [
        { projectId: projectAId, ownerId: userAId, apiId: apiAId },
        { projectId: projectAId, ownerId: userAId, apiId: apiNoBaselineId },
        { projectId: projectBId, ownerId: userBId, apiId: apiBId },
      ],
      versions: [baselineVersion],
      subscriptionsByApi: { [apiAId]: subscriptionsForApiA },
      suitesByApi: { [apiAId]: suitesForApiA },
    });
    keysStore = keys;

    const mockRunner: OasdiffRunner = {
      async runDiff() {
        return mockFindings;
      },
    };

    const cicdService = createCicdService({
      cicdRepository: repo,
      oasdiffRunner: mockRunner,
      onCiEvent: async (projectId, eventType, payload) => {
        firedEvents.push({ projectId, eventType, payload });
      },
    });

    app = createApp({ cicdService });
  });

  it('creates, lists without exposing keyHash, and revokes project API keys', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/cicd/keys`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'GitHub Actions PR Gate', expiresInDays: 90 });

    expect(createRes.status).toBe(201);
    expect(createRes.body.rawKey).toMatch(/^qyb_[a-f0-9]{32}$/);
    expect(createRes.body.apiKey.keyHash).toBeUndefined();
    expect(createRes.body.apiKey.expiresAt).not.toBeNull();
    const keyId = createRes.body.apiKey.id as string;

    const duplicateRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/cicd/keys`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'GitHub Actions PR Gate' });
    expect(duplicateRes.status).toBe(409);

    const listRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/cicd/keys`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.apiKeys).toHaveLength(1);
    expect(listRes.body.apiKeys[0].keyHash).toBeUndefined();

    const revokeRes = await request(app)
      .delete(`/api/v1/projects/${projectAId}/cicd/keys/${keyId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(revokeRes.status).toBe(204);

    // Revoked key is immediately rejected with 401 INVALID_API_KEY.
    const gateWithRevoked = await request(app)
      .post('/api/v1/cicd/check')
      .set('X-API-Key', createRes.body.rawKey as string)
      .send({
        apiServiceId: apiAId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
      });
    expect(gateWithRevoked.status).toBe(401);
    expect(gateWithRevoked.body.error.code).toBe('INVALID_API_KEY');
  });

  it('returns 200 PASS, 200 WARN, and 422 FAIL with consumer blast radius and suite evaluation', async () => {
    const keyRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/cicd/keys`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'PR Runner' });
    const rawKey = keyRes.body.rawKey as string;

    // 1. PASS: no breaking or warning findings, required GET /orders (200) passes.
    mockFindings = [
      {
        changeType: 'api-endpoint-added',
        severity: 'INFO',
        endpointPath: '/orders/export',
        httpMethod: 'GET',
        description: 'Added GET /orders/export',
        level: 1,
      },
    ];

    const passRes = await request(app)
      .post('/api/v1/cicd/check')
      .set('Authorization', `Bearer ${rawKey}`)
      .send({
        apiServiceId: apiAId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
        gitContext: { branch: 'feat/export', commitSha: 'abc1234', pullRequestNumber: 12 },
      });
    expect(passRes.status).toBe(200);
    expect(passRes.body.decision).toBe('PASS');
    expect(passRes.body.baseVersionTag).toBe('v1.0.0');
    expect(passRes.body.suiteResults[0].status).toBe('PASSED');

    // 2. WARN: warning finding present with failOnWarning: false.
    mockFindings = [
      {
        changeType: 'request-parameter-deprecated',
        severity: 'WARNING',
        endpointPath: '/orders',
        httpMethod: 'GET',
        description: 'Query parameter deprecated',
        level: 2,
      },
    ];

    const warnRes = await request(app)
      .post('/api/v1/cicd/check')
      .set('X-API-Key', rawKey)
      .send({
        apiServiceId: apiAId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
      });
    expect(warnRes.status).toBe(200);
    expect(warnRes.body.decision).toBe('WARN');

    // 3. FAIL (422): breaking finding impacts Checkout App and fails compatibility suite.
    mockFindings = [
      {
        changeType: 'api-path-removed',
        severity: 'BREAKING',
        endpointPath: '/orders',
        httpMethod: 'DELETE',
        description: 'DELETE /orders was removed',
        level: 3,
      },
    ];

    const failRes = await request(app)
      .post('/api/v1/cicd/check')
      .set('X-API-Key', rawKey)
      .send({
        apiServiceId: apiAId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
        gitContext: { branch: 'breaking/remove-delete', commitSha: 'def5678', pullRequestNumber: 15 },
      });

    expect(failRes.status).toBe(422);
    expect(failRes.body.decision).toBe('FAIL');
    expect(failRes.body.summary).toMatchObject({
      breakingCount: 1,
      impactedConsumersCount: 1,
      suitesEvaluated: 1,
      suitesFailed: 1,
    });
    expect(failRes.body.impactedConsumers[0]).toMatchObject({
      consumerId,
      name: 'Checkout App',
      highestSeverity: 'BREAKING',
    });
    expect(firedEvents.map((e) => e.eventType)).toEqual([
      'BREAKING_CHANGE',
      'COMPATIBILITY_FAILED',
    ]);

    // Check audit history via JWT-protected runs endpoint.
    const runsRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/cicd/apis/${apiAId}/runs`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(runsRes.status).toBe(200);
    expect(runsRes.body.runs).toHaveLength(3);
  });

  it('rejects expired/invalid API keys (401), missing baselines (400), and cross-project APIs (404)', async () => {
    const expiredRawKey = 'qyb_00000000000000000000000000000001';
    keysStore.push({
      id: crypto.randomUUID(),
      projectId: projectAId,
      name: 'Expired Key',
      keyPrefix: 'qyb_00000000...',
      keyHash: hashApiKey(expiredRawKey),
      lastUsedAt: null,
      expiresAt: new Date(Date.now() - 60_000),
      revokedAt: null,
      createdAt: new Date(),
    });

    const expiredRes = await request(app)
      .post('/api/v1/cicd/check')
      .set('X-API-Key', expiredRawKey)
      .send({
        apiServiceId: apiAId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
      });
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe('INVALID_API_KEY');

    const keyRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/cicd/keys`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Active Key' });
    const rawKey = keyRes.body.rawKey as string;

    const noBaselineRes = await request(app)
      .post('/api/v1/cicd/check')
      .set('X-API-Key', rawKey)
      .send({
        apiServiceId: apiNoBaselineId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
      });
    expect(noBaselineRes.status).toBe(400);
    expect(noBaselineRes.body.error.code).toBe('NO_BASELINE_VERSION');

    const crossProjectApiRes = await request(app)
      .post('/api/v1/cicd/check')
      .set('X-API-Key', rawKey)
      .send({
        apiServiceId: apiBId,
        specFormat: 'YAML',
        rawSpecContent: CANDIDATE_SPEC_YAML,
      });
    expect(crossProjectApiRes.status).toBe(404);
    expect(crossProjectApiRes.body.error.code).toBe('API_NOT_FOUND');

    const crossUserManage = await request(app)
      .get(`/api/v1/projects/${projectAId}/cicd/keys`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUserManage.status).toBe(404);
    expect(crossUserManage.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  it('logs onCiEvent dispatch errors with context without failing the CI check response', async () => {
    const { repo } = createInMemoryCicdRepository({
      ownedApis: [{ projectId: projectAId, ownerId: userAId, apiId: apiAId }],
      versions: [baselineVersion],
      subscriptionsByApi: { [apiAId]: subscriptionsForApiA },
      suitesByApi: { [apiAId]: suitesForApiA },
    });

    const failingService = createCicdService({
      cicdRepository: repo,
      oasdiffRunner: {
        async runDiff() {
          return [
            {
              changeType: 'api-path-removed',
              severity: 'BREAKING',
              endpointPath: '/orders',
              httpMethod: 'DELETE',
              description: 'DELETE /orders was removed',
              level: 3,
            },
          ];
        },
      },
      onCiEvent: async (_projectId, eventType) => {
        throw new Error(`Webhook dispatch failed for ${eventType}`);
      },
    });

    const localApp = createApp({ cicdService: failingService });
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const keyRes = await request(localApp)
        .post(`/api/v1/projects/${projectAId}/cicd/keys`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ name: 'Error Log Key' });
      const rawKey = keyRes.body.rawKey as string;

      const failRes = await request(localApp)
        .post('/api/v1/cicd/check')
        .set('X-API-Key', rawKey)
        .send({
          apiServiceId: apiAId,
          specFormat: 'YAML',
          rawSpecContent: CANDIDATE_SPEC_YAML,
        });

      expect(failRes.status).toBe(422);
      expect(failRes.body.decision).toBe('FAIL');

      expect(consoleErrorSpy).toHaveBeenCalledTimes(2);

      const firstLog = JSON.parse(String(consoleErrorSpy.mock.calls[0]?.[0])) as Record<
        string,
        unknown
      >;
      const secondLog = JSON.parse(String(consoleErrorSpy.mock.calls[1]?.[0])) as Record<
        string,
        unknown
      >;

      expect(firstLog).toMatchObject({
        level: 'error',
        projectId: projectAId,
        eventType: 'BREAKING_CHANGE',
        checkRunId: failRes.body.checkRunId,
        error: 'Webhook dispatch failed for BREAKING_CHANGE',
      });
      expect(secondLog).toMatchObject({
        level: 'error',
        projectId: projectAId,
        eventType: 'COMPATIBILITY_FAILED',
        checkRunId: failRes.body.checkRunId,
        error: 'Webhook dispatch failed for COMPATIBILITY_FAILED',
      });
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
