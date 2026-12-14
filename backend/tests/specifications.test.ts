import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import {
  MAX_SPEC_BYTES,
  parseAndValidateOpenApiSpec,
} from '../src/modules/specifications/specifications.parser';
import {
  ApiVersionRecord,
  createSpecificationsService,
  SpecificationsRepository,
} from '../src/modules/specifications/specifications.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

const VALID_OPENAPI_30_YAML = `
openapi: 3.0.3
info:
  title: Orders Service
  version: 1.0.0
paths:
  /orders:
    get:
      operationId: listOrders
      summary: List all orders
      responses:
        "200":
          description: OK
    post:
      operationId: createOrder
      summary: Create an order
      responses:
        "201":
          description: Created
  /orders/{orderId}:
    parameters:
      - name: orderId
        in: path
        required: true
        schema:
          type: string
    get:
      operationId: getOrderById
      responses:
        "200":
          description: OK
components:
  schemas:
    Order:
      type: object
    CreateOrderRequest:
      type: object
`;

const VALID_OPENAPI_31_JSON = JSON.stringify({
  openapi: '3.1.0',
  info: {
    title: 'Billing Service',
    version: '2.1.0',
  },
  paths: {
    '/invoices': {
      get: {
        operationId: 'listInvoices',
        summary: 'Fetch invoices',
        responses: {
          '200': { description: 'OK' },
        },
      },
    },
  },
  components: {
    schemas: {
      Invoice: { type: 'object' },
    },
  },
});

interface OwnedApiRef {
  projectId: string;
  ownerId: string;
  apiId: string;
}

// Store project ownership, API details, and uploaded specification versions in memory for testing.
function createInMemorySpecificationsRepository(
  ownedApis: OwnedApiRef[]
): SpecificationsRepository {
  const versions: ApiVersionRecord[] = [];

  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      return ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async findVersionByTag(
      apiServiceId: string,
      versionTag: string
    ): Promise<ApiVersionRecord | null> {
      return (
        versions.find(
          (version) => version.apiServiceId === apiServiceId && version.versionTag === versionTag
        ) ?? null
      );
    },
    async createVersion(data): Promise<ApiVersionRecord> {
      const record: ApiVersionRecord = {
        id: crypto.randomUUID(),
        apiServiceId: data.apiServiceId,
        versionTag: data.versionTag,
        specFormat: data.specFormat,
        rawSpecContent: data.rawSpecContent,
        specHash: data.specHash,
        createdAt: new Date(),
      };
      versions.push(record);
      return record;
    },
  };
}

describe('OpenAPI specification parser (parseAndValidateOpenApiSpec)', () => {
  it('computes identical deterministic SHA-256 specHash regardless of formatting or key order', () => {
    const specA = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Users', version: '1.0.0' },
      paths: { '/users': { get: { summary: 'List users' } } },
    });

    const specB = `
info:
  version: 1.0.0
  title: Users
paths:
  /users:
    get:
      summary: List users
openapi: 3.0.3
`;

    const resultA = parseAndValidateOpenApiSpec(specA, 'JSON');
    const resultB = parseAndValidateOpenApiSpec(specB, 'YAML');

    expect(resultA.specHash).toMatch(/^[a-f0-9]{64}$/);
    expect(resultA.specHash).toBe(resultB.specHash);
  });

  it('rejects empty or oversized (> 2 MB) specification payloads', () => {
    expect(() => parseAndValidateOpenApiSpec('   ', 'YAML')).toThrow(/cannot be empty/);

    const oversized = 'a'.repeat(MAX_SPEC_BYTES + 1);
    expect(() => parseAndValidateOpenApiSpec(oversized, 'YAML')).toThrow(/2 MB/);
  });

  it('rejects non-object roots in YAML or JSON', () => {
    expect(() => parseAndValidateOpenApiSpec('- item1\n- item2', 'YAML')).toThrow(
      /must be a valid object/
    );
    expect(() => parseAndValidateOpenApiSpec('"just a string"', 'JSON')).toThrow(
      /must be a valid object/
    );
  });
});

describe('Specifications route (POST /api/v1/projects/:projectId/apis/:apiId/specifications)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();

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
    const specificationsService = createSpecificationsService({
      specificationsRepository: createInMemorySpecificationsRepository([
        { projectId: projectAId, ownerId: userAId, apiId: apiAId },
      ]),
    });
    app = createApp({ specificationsService });
  });

  it('uploads a valid OpenAPI 3.0 YAML specification (201) and extracts metadata', async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'YAML',
        rawSpecContent: VALID_OPENAPI_30_YAML,
      });

    expect(response.status).toBe(201);
    expect(response.body.version).toMatchObject({
      apiServiceId: apiAId,
      versionTag: 'v1.0.0',
      specFormat: 'YAML',
    });
    expect(response.body.version.specHash).toMatch(/^[a-f0-9]{64}$/);
    expect(response.body.metadata).toEqual({
      openapiVersion: '3.0.3',
      title: 'Orders Service',
      apiSpecVersion: '1.0.0',
      endpointCount: 3,
      schemaCount: 2,
      operations: [
        {
          method: 'GET',
          path: '/orders',
          operationId: 'listOrders',
          summary: 'List all orders',
        },
        {
          method: 'POST',
          path: '/orders',
          operationId: 'createOrder',
          summary: 'Create an order',
        },
        {
          method: 'GET',
          path: '/orders/{orderId}',
          operationId: 'getOrderById',
          summary: null,
        },
      ],
    });
  });

  it('uploads a valid OpenAPI 3.1 JSON specification (201)', async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v2.1.0',
        specFormat: 'JSON',
        rawSpecContent: VALID_OPENAPI_31_JSON,
      });

    expect(response.status).toBe(201);
    expect(response.body.version).toMatchObject({
      versionTag: 'v2.1.0',
      specFormat: 'JSON',
    });
    expect(response.body.metadata).toMatchObject({
      openapiVersion: '3.1.0',
      title: 'Billing Service',
      apiSpecVersion: '2.1.0',
      endpointCount: 1,
      schemaCount: 1,
    });
  });

  it('rejects malformed YAML and JSON syntax with 400 Bad Request', async () => {
    const badYaml = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'YAML',
        rawSpecContent: 'openapi: 3.0.3\n  broken: [unclosed',
      });
    expect(badYaml.status).toBe(400);
    expect(badYaml.body.error.code).toBe('INVALID_SPEC_SYNTAX');

    const badJson = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'JSON',
        rawSpecContent: '{ "openapi": "3.0.3", ',
      });
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe('INVALID_SPEC_SYNTAX');
  });

  it('rejects missing info/paths and Swagger 2.0 specs with 400 Bad Request', async () => {
    const swagger2 = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v0.9.0',
        specFormat: 'JSON',
        rawSpecContent: JSON.stringify({
          swagger: '2.0',
          info: { title: 'Legacy API', version: '1.0.0' },
          paths: {},
        }),
      });
    expect(swagger2.status).toBe(400);
    expect(swagger2.body.error.code).toBe('UNSUPPORTED_OPENAPI_VERSION');

    const missingInfo = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'JSON',
        rawSpecContent: JSON.stringify({
          openapi: '3.0.3',
          paths: {},
        }),
      });
    expect(missingInfo.status).toBe(400);
    expect(missingInfo.body.error.code).toBe('INVALID_OPENAPI_SPEC');

    const missingPaths = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'JSON',
        rawSpecContent: JSON.stringify({
          openapi: '3.0.3',
          info: { title: 'No Paths API', version: '1.0.0' },
        }),
      });
    expect(missingPaths.status).toBe(400);
    expect(missingPaths.body.error.code).toBe('INVALID_OPENAPI_SPEC');
  });

  it('rejects duplicate versionTag on the same API with 409 Conflict', async () => {
    await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'YAML',
        rawSpecContent: VALID_OPENAPI_30_YAML,
      });

    const duplicate = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'JSON',
        rawSpecContent: VALID_OPENAPI_31_JSON,
      });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('VERSION_TAG_CONFLICT');
  });

  it('enforces authentication (401) and cross-user isolation (404)', async () => {
    const unauthenticated = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'YAML',
        rawSpecContent: VALID_OPENAPI_30_YAML,
      });
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe('UNAUTHORIZED');

    const crossUser = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/specifications`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'YAML',
        rawSpecContent: VALID_OPENAPI_30_YAML,
      });
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
