import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { AppError } from '../src/middleware/errorHandler';
import {
  ChangesRepository,
  ComparisonResult,
  createChangesService,
  DiffComparisonRecord,
  ImpactFindingRecord,
} from '../src/modules/changes/changes.service';
import {
  createCliOasdiffRunner,
  ExecFileRunner,
  mapOasdiffLevelToSeverity,
  OasdiffRunner,
  parseOasdiffJsonOutput,
} from '../src/modules/changes/oasdiff.runner';
import { ApiVersionRecord } from '../src/modules/specifications/specifications.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

const SPEC_V1_YAML = `
openapi: 3.0.3
info:
  title: Orders Service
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
  title: Orders Service
  version: 2.0.0
paths:
  /orders:
    post:
      responses:
        "201":
          description: Created
`;

interface OwnedApiRef {
  projectId: string;
  ownerId: string;
  apiId: string;
}

// Store project/API ownership, saved versions, and comparison history in memory for testing.
function createInMemoryChangesRepository(
  ownedApis: OwnedApiRef[],
  versions: ApiVersionRecord[]
): ChangesRepository {
  const comparisons: DiffComparisonRecord[] = [];
  const findingsStore: ImpactFindingRecord[] = [];

  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      return ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async findVersionByIdAndApi(
      versionId: string,
      apiServiceId: string
    ): Promise<ApiVersionRecord | null> {
      return (
        versions.find(
          (version) => version.id === versionId && version.apiServiceId === apiServiceId
        ) ?? null
      );
    },
    async saveCompletedComparison(data): Promise<ComparisonResult> {
      const comparisonId = crypto.randomUUID();
      const now = new Date();
      const comparison: DiffComparisonRecord = {
        id: comparisonId,
        apiServiceId: data.apiServiceId,
        baseVersionId: data.baseVersionId,
        targetVersionId: data.targetVersionId,
        status: 'COMPLETED',
        summaryJson: data.summary,
        createdAt: now,
      };
      comparisons.push(comparison);

      const createdFindings: ImpactFindingRecord[] = data.findings.map((item) => ({
        id: crypto.randomUUID(),
        comparisonId,
        severity: item.severity,
        changeType: item.changeType,
        endpointPath: item.endpointPath,
        httpMethod: item.httpMethod,
        description: item.description,
        createdAt: now,
      }));
      findingsStore.push(...createdFindings);

      return { comparison, findings: createdFindings };
    },
    async findAllComparisonsByApi(apiServiceId: string): Promise<DiffComparisonRecord[]> {
      return comparisons.filter((item) => item.apiServiceId === apiServiceId);
    },
    async findComparisonByIdAndApi(
      comparisonId: string,
      apiServiceId: string
    ): Promise<ComparisonResult | null> {
      const comparison = comparisons.find(
        (item) => item.id === comparisonId && item.apiServiceId === apiServiceId
      );
      if (!comparison) {
        return null;
      }

      const findings = findingsStore.filter((item) => item.comparisonId === comparison.id);
      return { comparison, findings };
    },
  };
}

describe('oasdiff runner utilities', () => {
  it('maps oasdiff levels to BREAKING, WARNING, and INFO', () => {
    expect(mapOasdiffLevelToSeverity(3)).toBe('BREAKING');
    expect(mapOasdiffLevelToSeverity(2)).toBe('WARNING');
    expect(mapOasdiffLevelToSeverity(1)).toBe('INFO');
    expect(mapOasdiffLevelToSeverity(0)).toBe('INFO');
  });

  it('parses valid oasdiff JSON arrays and empty/null outputs', () => {
    expect(parseOasdiffJsonOutput('')).toEqual([]);
    expect(parseOasdiffJsonOutput('null')).toEqual([]);

    const findings = parseOasdiffJsonOutput(
      JSON.stringify([
        {
          id: 'api-path-removed',
          text: 'Path GET /orders was removed',
          level: 3,
          operation: 'get',
          path: '/orders',
        },
        {
          id: 'api-endpoint-deprecated',
          text: 'Endpoint marked deprecated',
          level: 2,
          operation: 'POST',
          path: '/orders',
        },
        {
          id: 'api-info-updated',
          text: 'API title updated',
          level: 1,
        },
      ])
    );

    expect(findings).toEqual([
      {
        changeType: 'api-path-removed',
        severity: 'BREAKING',
        endpointPath: '/orders',
        httpMethod: 'GET',
        description: 'Path GET /orders was removed',
        level: 3,
      },
      {
        changeType: 'api-endpoint-deprecated',
        severity: 'WARNING',
        endpointPath: '/orders',
        httpMethod: 'POST',
        description: 'Endpoint marked deprecated',
        level: 2,
      },
      {
        changeType: 'api-info-updated',
        severity: 'INFO',
        endpointPath: '/',
        httpMethod: 'ALL',
        description: 'API title updated',
        level: 1,
      },
    ]);

    expect(() => parseOasdiffJsonOutput('{not-valid-json')).toThrow(AppError);
  });

  it('invokes execFile safely without shell and always cleans up temp files', async () => {
    let capturedTempDir = '';
    const mockExecFile: ExecFileRunner = async (_file, args, options) => {
      expect(options.shell).toBe(false);
      expect(args[0]).toBe('changelog');
      expect(args[3]).toBe('--format');
      expect(args[4]).toBe('json');

      capturedTempDir = path.dirname(args[1]);
      const baseContent = await fs.readFile(args[1], 'utf8');
      expect(baseContent).toBe(SPEC_V1_YAML);

      return {
        stdout: JSON.stringify([
          {
            id: 'api-path-removed',
            text: 'GET /orders removed',
            level: 3,
            operation: 'GET',
            path: '/orders',
          },
        ]),
        stderr: '',
      };
    };

    const runner = createCliOasdiffRunner({
      binaryPath: 'oasdiff',
      timeoutMs: 5000,
      execFileFn: mockExecFile,
    });

    const result = await runner.runDiff(SPEC_V1_YAML, SPEC_V2_YAML);
    expect(result).toHaveLength(1);
    expect(result[0].severity).toBe('BREAKING');

    await expect(fs.access(capturedTempDir)).rejects.toThrow();
  });

  it('translates ENOENT and timeouts into 502 / 504 AppErrors and still cleans up temp dir', async () => {
    let tempDirOnEnoent = '';
    const enoentExec: ExecFileRunner = async (_file, args) => {
      tempDirOnEnoent = path.dirname(args[1]);
      const err = new Error('spawn oasdiff ENOENT') as NodeJS.ErrnoException;
      err.code = 'ENOENT';
      throw err;
    };

    const runnerEnoent = createCliOasdiffRunner({
      binaryPath: 'missing-oasdiff',
      timeoutMs: 5000,
      execFileFn: enoentExec,
    });

    await expect(runnerEnoent.runDiff(SPEC_V1_YAML, SPEC_V2_YAML)).rejects.toMatchObject({
      statusCode: 502,
      code: 'OASDIFF_NOT_FOUND',
    });
    await expect(fs.access(tempDirOnEnoent)).rejects.toThrow();

    const timeoutExec: ExecFileRunner = async () => {
      const err = new Error('timed out') as NodeJS.ErrnoException & { killed?: boolean };
      err.killed = true;
      throw err;
    };

    const runnerTimeout = createCliOasdiffRunner({
      binaryPath: 'oasdiff',
      timeoutMs: 1000,
      execFileFn: timeoutExec,
    });

    await expect(runnerTimeout.runDiff(SPEC_V1_YAML, SPEC_V2_YAML)).rejects.toMatchObject({
      statusCode: 504,
      code: 'OASDIFF_TIMEOUT',
    });
  });
});

describe('Changes routes (/api/v1/projects/:projectId/apis/:apiId/changes)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();
  const otherApiId = crypto.randomUUID();

  const version1Id = crypto.randomUUID();
  const version2Id = crypto.randomUUID();
  const otherApiVersionId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();

  const storedVersions: ApiVersionRecord[] = [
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
      rawSpecContent: SPEC_V2_YAML,
      specHash: 'b'.repeat(64),
      createdAt: new Date('2026-01-02T10:00:00.000Z'),
    },
    {
      id: otherApiVersionId,
      apiServiceId: otherApiId,
      versionTag: 'v1.0.0',
      specFormat: 'YAML',
      rawSpecContent: SPEC_V1_YAML,
      specHash: 'c'.repeat(64),
      createdAt: new Date('2026-01-03T10:00:00.000Z'),
    },
  ];

  const defaultMockRunner: OasdiffRunner = {
    async runDiff() {
      return [
        {
          changeType: 'api-path-removed',
          severity: 'BREAKING',
          endpointPath: '/orders',
          httpMethod: 'GET',
          description: 'Endpoint GET /orders was removed',
          level: 3,
        },
        {
          changeType: 'request-parameter-deprecated',
          severity: 'WARNING',
          endpointPath: '/orders',
          httpMethod: 'POST',
          description: 'Header parameter X-Trace was deprecated',
          level: 2,
        },
        {
          changeType: 'api-endpoint-added',
          severity: 'INFO',
          endpointPath: '/orders',
          httpMethod: 'POST',
          description: 'Endpoint POST /orders was added',
          level: 1,
        },
      ];
    },
  };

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
    const changesService = createChangesService({
      changesRepository: createInMemoryChangesRepository(
        [
          { projectId: projectAId, ownerId: userAId, apiId: apiAId },
          { projectId: projectAId, ownerId: userAId, apiId: otherApiId },
        ],
        storedVersions
      ),
      oasdiffRunner: defaultMockRunner,
    });
    app = createApp({ changesService });
  });

  it('runs a comparison (201), classifies findings, and retrieves comparison history and details (200)', async () => {
    const runRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseVersionId: version1Id, targetVersionId: version2Id });

    expect(runRes.status).toBe(201);
    expect(runRes.body.comparison).toMatchObject({
      apiServiceId: apiAId,
      baseVersionId: version1Id,
      targetVersionId: version2Id,
      status: 'COMPLETED',
      summaryJson: {
        totalChanges: 3,
        breakingCount: 1,
        warningCount: 1,
        infoCount: 1,
        hasBreakingChanges: true,
      },
    });
    expect(runRes.body.findings).toHaveLength(3);

    const comparisonId = runRes.body.comparison.id as string;

    const listRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.comparisons).toHaveLength(1);
    expect(listRes.body.comparisons[0].id).toBe(comparisonId);

    const getRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes/${comparisonId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.comparison.id).toBe(comparisonId);
    expect(getRes.body.findings).toHaveLength(3);
  });

  it('returns 400 Bad Request when baseVersionId === targetVersionId or UUIDs are invalid', async () => {
    const sameIds = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseVersionId: version1Id, targetVersionId: version1Id });
    expect(sameIds.status).toBe(400);
    expect(sameIds.body.error.code).toBe('VALIDATION_ERROR');

    const badParam = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes/not-a-uuid`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(badParam.status).toBe(400);
    expect(badParam.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 when a version belongs to another API, and enforces 401/404 isolation', async () => {
    const otherApiVersionRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseVersionId: version1Id, targetVersionId: otherApiVersionId });
    expect(otherApiVersionRes.status).toBe(404);
    expect(otherApiVersionRes.body.error.code).toBe('VERSION_NOT_FOUND');

    const unauthRes = await request(app).get(
      `/api/v1/projects/${projectAId}/apis/${apiAId}/changes`
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.error.code).toBe('UNAUTHORIZED');

    const crossUserRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ baseVersionId: version1Id, targetVersionId: version2Id });
    expect(crossUserRes.status).toBe(404);
    expect(crossUserRes.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  it('returns 502 Bad Gateway cleanly when oasdiff execution fails', async () => {
    const failingService = createChangesService({
      changesRepository: createInMemoryChangesRepository(
        [{ projectId: projectAId, ownerId: userAId, apiId: apiAId }],
        storedVersions
      ),
      oasdiffRunner: {
        async runDiff() {
          throw new AppError('oasdiff CLI binary was not found on the server', 502, 'OASDIFF_NOT_FOUND');
        },
      },
    });
    const failingApp = createApp({ changesService: failingService });

    const response = await request(failingApp)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/changes`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseVersionId: version1Id, targetVersionId: version2Id });

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('OASDIFF_NOT_FOUND');
  });
});
