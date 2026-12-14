import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { ApiVersionRecord } from '../src/modules/specifications/specifications.service';
import {
  createVersionsService,
  VersionsRepository,
} from '../src/modules/versions/versions.service';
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
      operationId: listOrders
      summary: List orders
      responses:
        "200":
          description: OK
`;

const SPEC_V2_JSON = JSON.stringify({
  openapi: '3.1.0',
  info: {
    title: 'Orders Service',
    version: '2.0.0',
  },
  paths: {
    '/orders': {
      get: {
        operationId: 'listOrders',
        summary: 'List orders',
        responses: { '200': { description: 'OK' } },
      },
      post: {
        operationId: 'createOrder',
        summary: 'Create order',
        responses: { '201': { description: 'Created' } },
      },
    },
  },
  components: {
    schemas: {
      Order: { type: 'object' },
    },
  },
});

interface OwnedApiRef {
  projectId: string;
  ownerId: string;
  apiId: string;
}

// Store project ownership, API details, and saved API versions in memory for testing.
function createInMemoryVersionsRepository(
  ownedApis: OwnedApiRef[],
  initialVersions: ApiVersionRecord[]
): VersionsRepository {
  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      return ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async findAllByApi(apiServiceId: string): Promise<ApiVersionRecord[]> {
      return initialVersions.filter((version) => version.apiServiceId === apiServiceId);
    },
    async findByIdAndApi(
      versionId: string,
      apiServiceId: string
    ): Promise<ApiVersionRecord | null> {
      return (
        initialVersions.find(
          (version) => version.id === versionId && version.apiServiceId === apiServiceId
        ) ?? null
      );
    },
  };
}

describe('Versions routes (/api/v1/projects/:projectId/apis/:apiId/versions)', () => {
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
      specFormat: 'JSON',
      rawSpecContent: SPEC_V2_JSON,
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
    const versionsService = createVersionsService({
      versionsRepository: createInMemoryVersionsRepository(
        [
          { projectId: projectAId, ownerId: userAId, apiId: apiAId },
          { projectId: projectAId, ownerId: userAId, apiId: otherApiId },
        ],
        storedVersions
      ),
    });
    app = createApp({ versionsService });
  });

  it('lists API version history newest first without leaking rawSpecContent (200)', async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/versions`)
      .set('Authorization', `Bearer ${userAToken}`);

    expect(response.status).toBe(200);
    expect(response.body.versions).toHaveLength(2);
    expect(response.body.versions[0]).toMatchObject({
      id: version2Id,
      versionTag: 'v2.0.0',
      specFormat: 'JSON',
      metadata: {
        openapiVersion: '3.1.0',
        title: 'Orders Service',
        apiSpecVersion: '2.0.0',
        endpointCount: 2,
        schemaCount: 1,
      },
    });
    expect(response.body.versions[1].id).toBe(version1Id);
    expect(response.body.versions[0].rawSpecContent).toBeUndefined();
    expect(response.body.versions[1].rawSpecContent).toBeUndefined();
  });

  it('fetches a single version by ID with full rawSpecContent and metadata (200)', async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/versions/${version1Id}`)
      .set('Authorization', `Bearer ${userAToken}`);

    expect(response.status).toBe(200);
    expect(response.body.version).toMatchObject({
      id: version1Id,
      apiServiceId: apiAId,
      versionTag: 'v1.0.0',
      specFormat: 'YAML',
      rawSpecContent: SPEC_V1_YAML,
      metadata: {
        openapiVersion: '3.0.3',
        title: 'Orders Service',
        apiSpecVersion: '1.0.0',
        endpointCount: 1,
        schemaCount: 0,
      },
    });
  });

  it('fetches a valid comparison pair via /versions/compare (200)', async () => {
    const response = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/versions/compare?baseVersionId=${version1Id}&targetVersionId=${version2Id}`
      )
      .set('Authorization', `Bearer ${userAToken}`);

    expect(response.status).toBe(200);
    expect(response.body.baseVersion.id).toBe(version1Id);
    expect(response.body.baseVersion.rawSpecContent).toBe(SPEC_V1_YAML);
    expect(response.body.targetVersion.id).toBe(version2Id);
    expect(response.body.targetVersion.rawSpecContent).toBe(SPEC_V2_JSON);
  });

  it('returns 400 Bad Request for identical version IDs, missing query params, or non-UUID IDs', async () => {
    const sameIds = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/versions/compare?baseVersionId=${version1Id}&targetVersionId=${version1Id}`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(sameIds.status).toBe(400);
    expect(sameIds.body.error.code).toBe('VALIDATION_ERROR');

    const missingQuery = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/versions/compare?baseVersionId=${version1Id}`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(missingQuery.status).toBe(400);
    expect(missingQuery.body.error.code).toBe('VALIDATION_ERROR');

    const nonUuidParam = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/versions/not-a-uuid`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(nonUuidParam.status).toBe(400);
    expect(nonUuidParam.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 when a version belongs to a different API', async () => {
    const singleFromOtherApi = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/versions/${otherApiVersionId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(singleFromOtherApi.status).toBe(404);
    expect(singleFromOtherApi.body.error.code).toBe('VERSION_NOT_FOUND');

    const compareFromOtherApi = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/versions/compare?baseVersionId=${version1Id}&targetVersionId=${otherApiVersionId}`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(compareFromOtherApi.status).toBe(404);
    expect(compareFromOtherApi.body.error.code).toBe('VERSION_NOT_FOUND');
  });

  it('enforces authentication (401) and cross-user isolation (404)', async () => {
    const unauthList = await request(app).get(
      `/api/v1/projects/${projectAId}/apis/${apiAId}/versions`
    );
    expect(unauthList.status).toBe(401);
    expect(unauthList.body.error.code).toBe('UNAUTHORIZED');

    const unauthCompare = await request(app).get(
      `/api/v1/projects/${projectAId}/apis/${apiAId}/versions/compare?baseVersionId=${version1Id}&targetVersionId=${version2Id}`
    );
    expect(unauthCompare.status).toBe(401);

    const crossUserList = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/versions`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUserList.status).toBe(404);
    expect(crossUserList.body.error.code).toBe('PROJECT_NOT_FOUND');

    const crossUserGet = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/versions/${version1Id}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUserGet.status).toBe(404);
    expect(crossUserGet.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
