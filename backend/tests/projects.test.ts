import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import {
  createProjectsService,
  ProjectRecord,
  ProjectRepository,
} from '../src/modules/projects/projects.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

// Creates a temporary in-memory project store for testing.
function createInMemoryProjectRepository(): ProjectRepository {
  const projects: ProjectRecord[] = [];

  return {
    async create(data): Promise<ProjectRecord> {
      const now = new Date();
      const project: ProjectRecord = {
        id: crypto.randomUUID(),
        ownerId: data.ownerId,
        name: data.name,
        description: data.description,
        createdAt: now,
        updatedAt: now,
      };
      projects.push(project);
      return project;
    },
    async findAllByOwner(ownerId: string): Promise<ProjectRecord[]> {
      return projects.filter((project) => project.ownerId === ownerId);
    },
    async findByIdAndOwner(projectId: string, ownerId: string): Promise<ProjectRecord | null> {
      return (
        projects.find((project) => project.id === projectId && project.ownerId === ownerId) ?? null
      );
    },
    async findByNameAndOwner(ownerId: string, name: string): Promise<ProjectRecord | null> {
      return projects.find((project) => project.ownerId === ownerId && project.name === name) ?? null;
    },
    async update(projectId: string, data): Promise<ProjectRecord> {
      const index = projects.findIndex((project) => project.id === projectId);
      const existing = projects[index];
      const updated: ProjectRecord = {
        ...existing,
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        updatedAt: new Date(),
      };
      projects[index] = updated;
      return updated;
    },
    async delete(projectId: string): Promise<void> {
      const index = projects.findIndex((project) => project.id === projectId);
      if (index !== -1) {
        projects.splice(index, 1);
      }
    },
  };
}

describe('Projects routes (/api/v1/projects)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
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
    const projectsService = createProjectsService({
      projectRepository: createInMemoryProjectRepository(),
    });
    app = createApp({ projectsService });
  });

  it('rejects unauthenticated requests with 401 Unauthorized', async () => {
    const listRes = await request(app).get('/api/v1/projects');
    expect(listRes.status).toBe(401);
    expect(listRes.body.error.code).toBe('UNAUTHORIZED');

    const createRes = await request(app).post('/api/v1/projects').send({ name: 'Payments' });
    expect(createRes.status).toBe(401);
  });

  it('validates request payloads and UUID params (400)', async () => {
    const badBody = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'A' });
    expect(badBody.status).toBe(400);
    expect(badBody.body.error.code).toBe('VALIDATION_ERROR');

    const badParam = await request(app)
      .get('/api/v1/projects/not-a-uuid')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(badParam.status).toBe(400);
    expect(badParam.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('supports create, list, get, update, and delete for the owning user', async () => {
    const createRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Core Banking', description: 'Internal payment APIs' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.project).toMatchObject({
      name: 'Core Banking',
      description: 'Internal payment APIs',
      ownerId: userAId,
    });
    const projectId = createRes.body.project.id as string;

    const listRes = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.projects).toHaveLength(1);

    const getRes = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.project.id).toBe(projectId);

    const patchRes = await request(app)
      .patch(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Core Banking v2', description: null });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.project).toMatchObject({
      name: 'Core Banking v2',
      description: null,
    });

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteRes.status).toBe(204);

    const getAfterDelete = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(getAfterDelete.status).toBe(404);
  });

  it('returns 409 Conflict for duplicate project names per owner', async () => {
    await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Commerce' });

    const duplicateSameUser = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Commerce' });
    expect(duplicateSameUser.status).toBe(409);
    expect(duplicateSameUser.body.error.code).toBe('PROJECT_NAME_CONFLICT');

    // Another user can create a project with the same name.
    const otherUserCreate = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ name: 'Commerce' });
    expect(otherUserCreate.status).toBe(201);
  });

  it('enforces strict cross-user isolation (returns 404 for another user project)', async () => {
    const createRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Secret Project' });
    const projectId = createRes.body.project.id as string;

    const userBList = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(userBList.status).toBe(200);
    expect(userBList.body.projects).toEqual([]);

    const userBGet = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(userBGet.status).toBe(404);

    const userBPatch = await request(app)
      .patch(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ name: 'Hijacked' });
    expect(userBPatch.status).toBe(404);

    const userBDelete = await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(userBDelete.status).toBe(404);
  });
});
