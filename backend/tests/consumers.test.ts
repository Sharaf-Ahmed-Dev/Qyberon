import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import {
  ConsumerServiceRecord,
  ConsumersRepository,
  ConsumerWithDependencies,
  createConsumersService,
  EndpointDependencyRecord,
} from '../src/modules/consumers/consumers.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

interface OwnedApiRef {
  projectId: string;
  ownerId: string;
  apiId: string;
}

// Stores test data in memory to act like the database.
function createInMemoryConsumersRepository(ownedApis: OwnedApiRef[]): ConsumersRepository {
  const consumers: ConsumerServiceRecord[] = [];
  const dependencies: EndpointDependencyRecord[] = [];

  function attachDependencies(consumer: ConsumerServiceRecord): ConsumerWithDependencies {
    return {
      ...consumer,
      dependencies: dependencies.filter((dep) => dep.consumerServiceId === consumer.id),
    };
  }

  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      return ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async findConsumerByNameAndProject(
      projectId: string,
      name: string
    ): Promise<ConsumerServiceRecord | null> {
      return consumers.find((item) => item.projectId === projectId && item.name === name) ?? null;
    },
    async createConsumer(data): Promise<ConsumerWithDependencies> {
      const now = new Date();
      const created: ConsumerServiceRecord = {
        id: crypto.randomUUID(),
        projectId: data.projectId,
        name: data.name,
        ownerTeam: data.ownerTeam,
        contactEmail: data.contactEmail,
        description: data.description,
        createdAt: now,
        updatedAt: now,
      };
      consumers.push(created);
      return attachDependencies(created);
    },
    async findAllConsumersByProject(projectId: string): Promise<ConsumerWithDependencies[]> {
      return consumers
        .filter((item) => item.projectId === projectId)
        .map(attachDependencies);
    },
    async findConsumerByIdAndProject(
      consumerId: string,
      projectId: string
    ): Promise<ConsumerWithDependencies | null> {
      const consumer = consumers.find(
        (item) => item.id === consumerId && item.projectId === projectId
      );
      return consumer ? attachDependencies(consumer) : null;
    },
    async deleteConsumer(consumerId: string): Promise<void> {
      const index = consumers.findIndex((item) => item.id === consumerId);
      if (index !== -1) {
        consumers.splice(index, 1);
      }
      for (let i = dependencies.length - 1; i >= 0; i -= 1) {
        if (dependencies[i].consumerServiceId === consumerId) {
          dependencies.splice(i, 1);
        }
      }
    },
    async findDependencyDuplicate(
      consumerServiceId: string,
      apiServiceId: string,
      httpMethod: string,
      endpointPath: string
    ): Promise<EndpointDependencyRecord | null> {
      return (
        dependencies.find(
          (dep) =>
            dep.consumerServiceId === consumerServiceId &&
            dep.apiServiceId === apiServiceId &&
            dep.httpMethod === httpMethod &&
            dep.endpointPath === endpointPath
        ) ?? null
      );
    },
    async createDependency(data): Promise<EndpointDependencyRecord> {
      const created: EndpointDependencyRecord = {
        id: crypto.randomUUID(),
        consumerServiceId: data.consumerServiceId,
        apiServiceId: data.apiServiceId,
        httpMethod: data.httpMethod,
        endpointPath: data.endpointPath,
        notes: data.notes,
        createdAt: new Date(),
      };
      dependencies.push(created);
      return created;
    },
    async findDependencyByIdAndConsumer(
      dependencyId: string,
      consumerServiceId: string
    ): Promise<EndpointDependencyRecord | null> {
      return (
        dependencies.find(
          (dep) => dep.id === dependencyId && dep.consumerServiceId === consumerServiceId
        ) ?? null
      );
    },
    async deleteDependency(dependencyId: string): Promise<void> {
      const index = dependencies.findIndex((dep) => dep.id === dependencyId);
      if (index !== -1) {
        dependencies.splice(index, 1);
      }
    },
  };
}

describe('Consumers & Dependencies routes (/api/v1/projects/:projectId/consumers)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const projectBId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();
  const apiBId = crypto.randomUUID();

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
    const consumersService = createConsumersService({
      consumersRepository: createInMemoryConsumersRepository([
        { projectId: projectAId, ownerId: userAId, apiId: apiAId },
        { projectId: projectBId, ownerId: userBId, apiId: apiBId },
      ]),
    });
    app = createApp({ consumersService });
  });

  it('registers, lists, reads, and deletes a consumer service', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Checkout Web App',
        ownerTeam: 'Checkout Team',
        contactEmail: 'Checkout@Example.com',
        description: 'Frontend storefront checkout flow',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.consumer).toMatchObject({
      projectId: projectAId,
      name: 'Checkout Web App',
      ownerTeam: 'Checkout Team',
      contactEmail: 'checkout@example.com',
      dependencies: [],
    });
    const consumerId = createRes.body.consumer.id as string;

    const listRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/consumers`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.consumers).toHaveLength(1);

    const getRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/consumers/${consumerId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.consumer.id).toBe(consumerId);

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectAId}/consumers/${consumerId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteRes.status).toBe(204);

    const getDeleted = await request(app)
      .get(`/api/v1/projects/${projectAId}/consumers/${consumerId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getDeleted.status).toBe(404);
  });

  it('maps and removes endpoint dependencies and rejects duplicates with 409 Conflict', async () => {
    const createConsumer = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Mobile App',
        ownerTeam: 'Mobile',
        contactEmail: 'mobile@example.com',
      });
    const consumerId = createConsumer.body.consumer.id as string;

    const addDep = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        apiServiceId: apiAId,
        httpMethod: 'get',
        endpointPath: '/orders/',
        notes: 'Fetches customer order history',
      });

    expect(addDep.status).toBe(201);
    expect(addDep.body.dependency).toMatchObject({
      consumerServiceId: consumerId,
      apiServiceId: apiAId,
      httpMethod: 'GET',
      endpointPath: '/orders',
      notes: 'Fetches customer order history',
    });
    const dependencyId = addDep.body.dependency.id as string;

    const duplicateDep = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        apiServiceId: apiAId,
        httpMethod: 'GET',
        endpointPath: '/orders',
      });
    expect(duplicateDep.status).toBe(409);
    expect(duplicateDep.body.error.code).toBe('DEPENDENCY_CONFLICT');

    const getConsumer = await request(app)
      .get(`/api/v1/projects/${projectAId}/consumers/${consumerId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getConsumer.body.consumer.dependencies).toHaveLength(1);

    const removeDep = await request(app)
      .delete(
        `/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies/${dependencyId}`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(removeDep.status).toBe(204);

    const removeMissing = await request(app)
      .delete(
        `/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies/${dependencyId}`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(removeMissing.status).toBe(404);
  });

  it('validates payloads (400) and rejects dependencies targeting APIs outside the project (404)', async () => {
    const badConsumer = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'A',
        ownerTeam: 'T',
        contactEmail: 'not-an-email',
      });
    expect(badConsumer.status).toBe(400);
    expect(badConsumer.body.error.code).toBe('VALIDATION_ERROR');

    const created = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Partner Portal',
        ownerTeam: 'Partners',
        contactEmail: 'partners@example.com',
      });
    const consumerId = created.body.consumer.id as string;

    const badMethod = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        apiServiceId: apiAId,
        httpMethod: 'INVALID',
        endpointPath: '/orders',
      });
    expect(badMethod.status).toBe(400);

    const badPath = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        apiServiceId: apiAId,
        httpMethod: 'GET',
        endpointPath: 'orders',
      });
    expect(badPath.status).toBe(400);

    const otherProjectApi = await request(app)
      .post(`/api/v1/projects/${projectAId}/consumers/${consumerId}/dependencies`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        apiServiceId: apiBId,
        httpMethod: 'GET',
        endpointPath: '/orders',
      });
    expect(otherProjectApi.status).toBe(404);
    expect(otherProjectApi.body.error.code).toBe('API_NOT_FOUND');
  });

  it('enforces authentication (401) and cross-user isolation (404)', async () => {
    const unauth = await request(app).get(`/api/v1/projects/${projectAId}/consumers`);
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED');

    const crossUserList = await request(app)
      .get(`/api/v1/projects/${projectAId}/consumers`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUserList.status).toBe(404);
    expect(crossUserList.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
