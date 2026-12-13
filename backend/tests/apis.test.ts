import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { EnvironmentName } from '../src/modules/apis/apis.schema';
import {
  ApiEnvironmentRecord,
  ApiServiceRecord,
  ApisRepository,
  createApisService,
} from '../src/modules/apis/apis.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

interface StoredProjectRef {
  id: string;
  ownerId: string;
}

// Simple in-memory store for APIs and DEV/STAGING/PROD environments scoped to projects.
function createInMemoryApisRepository(ownedProjects: StoredProjectRef[]): ApisRepository {
  const apis: Omit<ApiServiceRecord, 'environments'>[] = [];
  const environments: ApiEnvironmentRecord[] = [];

  function attachEnvironments(api: Omit<ApiServiceRecord, 'environments'>): ApiServiceRecord {
    return {
      ...api,
      environments: environments
        .filter((env) => env.apiServiceId === api.id)
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return ownedProjects.some((p) => p.id === projectId && p.ownerId === userId);
    },
    async findAllByProject(projectId: string): Promise<ApiServiceRecord[]> {
      return apis.filter((api) => api.projectId === projectId).map(attachEnvironments);
    },
    async findByIdAndProject(apiId: string, projectId: string): Promise<ApiServiceRecord | null> {
      const api = apis.find((item) => item.id === apiId && item.projectId === projectId);
      return api ? attachEnvironments(api) : null;
    },
    async findByNameAndProject(projectId: string, name: string): Promise<ApiServiceRecord | null> {
      const api = apis.find((item) => item.projectId === projectId && item.name === name);
      return api ? attachEnvironments(api) : null;
    },
    async create(data): Promise<ApiServiceRecord> {
      const now = new Date();
      const created: Omit<ApiServiceRecord, 'environments'> = {
        id: crypto.randomUUID(),
        projectId: data.projectId,
        name: data.name,
        basePath: data.basePath,
        description: data.description,
        createdAt: now,
        updatedAt: now,
      };
      apis.push(created);
      return attachEnvironments(created);
    },
    async update(apiId: string, data): Promise<ApiServiceRecord> {
      const index = apis.findIndex((item) => item.id === apiId);
      const existing = apis[index];
      const updated: Omit<ApiServiceRecord, 'environments'> = {
        ...existing,
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.basePath !== undefined ? { basePath: data.basePath } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        updatedAt: new Date(),
      };
      apis[index] = updated;
      return attachEnvironments(updated);
    },
    async delete(apiId: string): Promise<void> {
      const index = apis.findIndex((item) => item.id === apiId);
      if (index !== -1) {
        apis.splice(index, 1);
      }
      for (let i = environments.length - 1; i >= 0; i -= 1) {
        if (environments[i].apiServiceId === apiId) {
          environments.splice(i, 1);
        }
      }
    },
    async upsertEnvironment(data): Promise<ApiEnvironmentRecord> {
      const existingIndex = environments.findIndex(
        (env) => env.apiServiceId === data.apiServiceId && env.name === data.name
      );
      const now = new Date();

      if (existingIndex !== -1) {
        const updated: ApiEnvironmentRecord = {
          ...environments[existingIndex],
          baseUrl: data.baseUrl,
          updatedAt: now,
        };
        environments[existingIndex] = updated;
        return updated;
      }

      const created: ApiEnvironmentRecord = {
        id: crypto.randomUUID(),
        apiServiceId: data.apiServiceId,
        name: data.name,
        baseUrl: data.baseUrl,
        createdAt: now,
        updatedAt: now,
      };
      environments.push(created);
      return created;
    },
    async findEnvironment(
      apiServiceId: string,
      name: EnvironmentName
    ): Promise<ApiEnvironmentRecord | null> {
      return (
        environments.find((env) => env.apiServiceId === apiServiceId && env.name === name) ?? null
      );
    },
    async deleteEnvironment(apiServiceId: string, name: EnvironmentName): Promise<void> {
      const index = environments.findIndex(
        (env) => env.apiServiceId === apiServiceId && env.name === name
      );
      if (index !== -1) {
        environments.splice(index, 1);
      }
    },
  };
}

describe('APIs & Environments routes (/api/v1/projects/:projectId/apis)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();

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
    const apisService = createApisService({
      apisRepository: createInMemoryApisRepository([{ id: projectAId, ownerId: userAId }]),
    });
    app = createApp({ apisService });
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const response = await request(app).get(`/api/v1/projects/${projectAId}/apis`);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('validates basePath, environment names, and URLs (400)', async () => {
    const badBasePath = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Orders API', basePath: 'orders' });
    expect(badBasePath.status).toBe(400);
    expect(badBasePath.body.error.code).toBe('VALIDATION_ERROR');

    const created = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Orders API', basePath: '/orders' });
    const apiId = created.body.api.id as string;

    const badEnvName = await request(app)
      .put(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/LOCAL`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseUrl: 'https://local.example.com' });
    expect(badEnvName.status).toBe(400);

    const badProtocol = await request(app)
      .put(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/DEV`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseUrl: 'ftp://dev.example.com' });
    expect(badProtocol.status).toBe(400);
  });

  it('supports full API CRUD and duplicate name conflict handling (409)', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Payments API',
        basePath: '/api/payments',
        description: 'Handles card charges',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.api).toMatchObject({
      projectId: projectAId,
      name: 'Payments API',
      basePath: '/api/payments',
      environments: [],
    });
    const apiId = createRes.body.api.id as string;

    const duplicateRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Payments API', basePath: '/api/payments-v2' });
    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.error.code).toBe('API_NAME_CONFLICT');

    const listRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.apis).toHaveLength(1);

    const patchRes = await request(app)
      .patch(`/api/v1/projects/${projectAId}/apis/${apiId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Payments Core API', basePath: '/api/v2/payments' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.api).toMatchObject({
      name: 'Payments Core API',
      basePath: '/api/v2/payments',
    });

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectAId}/apis/${apiId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteRes.status).toBe(204);

    const getDeleted = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getDeleted.status).toBe(404);
  });

  it('upserts and deletes DEV, STAGING, and PROD environments on an API', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Billing API', basePath: '/billing' });
    const apiId = createRes.body.api.id as string;

    const putDev = await request(app)
      .put(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/DEV`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseUrl: 'https://dev-billing.example.com' });
    expect(putDev.status).toBe(200);
    expect(putDev.body.environment).toMatchObject({
      name: 'DEV',
      baseUrl: 'https://dev-billing.example.com',
    });

    // Updating the same environment updates baseUrl in place.
    const updateDev = await request(app)
      .put(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/DEV`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ baseUrl: 'https://dev2-billing.example.com' });
    expect(updateDev.status).toBe(200);
    expect(updateDev.body.environment.baseUrl).toBe('https://dev2-billing.example.com');

    await request(app)
      .put(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/PROD`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ environment: 'PROD', baseUrl: 'https://billing.example.com' });

    const getApi = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getApi.status).toBe(200);
    expect(getApi.body.api.environments).toHaveLength(2);

    const deleteDev = await request(app)
      .delete(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/DEV`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteDev.status).toBe(204);

    const deleteMissing = await request(app)
      .delete(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/STAGING`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteMissing.status).toBe(404);
  });

  it('enforces cross-user isolation on project APIs and environments', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Private API', basePath: '/private' });
    const apiId = createRes.body.api.id as string;

    const otherList = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(otherList.status).toBe(404);
    expect(otherList.body.error.code).toBe('PROJECT_NOT_FOUND');

    const otherCreate = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ name: 'Rogue API', basePath: '/rogue' });
    expect(otherCreate.status).toBe(404);

    const otherEnv = await request(app)
      .put(`/api/v1/projects/${projectAId}/apis/${apiId}/environments/PROD`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ baseUrl: 'https://evil.example.com' });
    expect(otherEnv.status).toBe(404);
  });
});
