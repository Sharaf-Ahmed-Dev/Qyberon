import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { getEnv, resetEnvCache } from '../src/config/env';
import { disconnectPrisma, getPrismaClient } from '../src/db/prisma';
import { createCliOasdiffRunner } from '../src/modules/changes/oasdiff.runner';

const RUN_E2E = process.env.RUN_E2E_TESTS === 'true';

const E2E_SPEC_V1_YAML = `
openapi: 3.0.3
info:
  title: QYBERON E2E Orders API
  version: 1.0.0
paths:
  /orders:
    get:
      operationId: listOrders
      summary: List orders
      parameters:
        - name: includeItems
          in: query
          required: false
          schema:
            type: boolean
      responses:
        "200":
          description: OK
    delete:
      operationId: deleteAllOrders
      summary: Delete all orders
      responses:
        "204":
          description: Deleted
`;

const E2E_SPEC_V2_YAML = `
openapi: 3.0.3
info:
  title: QYBERON E2E Orders API
  version: 2.0.0
paths:
  /orders:
    get:
      operationId: listOrders
      summary: List orders
      parameters:
        - name: includeItems
          in: query
          required: false
          deprecated: true
          schema:
            type: boolean
      responses:
        "200":
          description: OK
    post:
      operationId: createOrder
      summary: Create an order
      responses:
        "201":
          description: Created
`;

// Run these tests only when RUN_E2E_TESTS=true. Normal unit tests do not need a live database or oasdiff.
describe.skipIf(!RUN_E2E)('QYBERON End-to-End Integration (Real oasdiff + PostgreSQL)', () => {
  const createdUserIds: string[] = [];
  const createdProjectIds: string[] = [];
  const createdApiIds: string[] = [];

  beforeAll(() => {
    resetEnvCache();
    // Check that DATABASE_URL, JWT_SECRET, and OASDIFF_PATH are loaded and valid before starting the tests.
    getEnv();
  });

  afterAll(async () => {
    const prisma = getPrismaClient();

    try {
      // Delete related records before deleting versions so the DiffComparison foreign key rules are followed.
      if (createdApiIds.length > 0) {
        await prisma.diffComparison.deleteMany({
          where: { apiServiceId: { in: createdApiIds } },
        });
      }

      if (createdProjectIds.length > 0) {
        await prisma.consumerService.deleteMany({
          where: { projectId: { in: createdProjectIds } },
        });
      }

      if (createdApiIds.length > 0) {
        await prisma.apiVersion.deleteMany({
          where: { apiServiceId: { in: createdApiIds } },
        });
        await prisma.apiService.deleteMany({
          where: { id: { in: createdApiIds } },
        });
      }

      if (createdProjectIds.length > 0) {
        await prisma.project.deleteMany({
          where: { id: { in: createdProjectIds } },
        });
      }

      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
    } finally {
      await disconnectPrisma();
      resetEnvCache();
    }
  });

  it('runs the real oasdiff CLI binary and classifies breaking and non-breaking changes', async () => {
    const runner = createCliOasdiffRunner();
    const findings = await runner.runDiff(E2E_SPEC_V1_YAML, E2E_SPEC_V2_YAML, {
      baseFormat: 'YAML',
      targetFormat: 'YAML',
    });

    expect(findings.length).toBeGreaterThanOrEqual(3);

    const removedEndpoint = findings.find(
      (item) =>
        item.severity === 'BREAKING' &&
        item.httpMethod === 'DELETE' &&
        item.endpointPath === '/orders'
    );
    expect(removedEndpoint).toBeDefined();

    const addedEndpoint = findings.find(
      (item) =>
        item.severity === 'INFO' &&
        item.httpMethod === 'POST' &&
        item.endpointPath === '/orders'
    );
    expect(addedEndpoint).toBeDefined();

    // Depending on the installed oasdiff version, a deprecated query parameter may be WARNING or INFO.
    const deprecatedParam = findings.find(
      (item) =>
        item.httpMethod === 'GET' &&
        item.endpointPath === '/orders' &&
        (item.severity === 'WARNING' || item.severity === 'INFO')
    );
    expect(deprecatedParam).toBeDefined();
  });

  it('completes full HTTP workflow against real PostgreSQL and oasdiff', async () => {
    const app = createApp();
    const uniqueSuffix = crypto.randomUUID();
    const email = `e2e-${uniqueSuffix}@qyberon.test`;

    // 1. Register user
    const registerRes = await request(app).post('/api/v1/auth/register').send({
      name: 'E2E Test Engineer',
      email,
      password: 'StrongE2EPassword123!',
    });
    expect(registerRes.status).toBe(201);
    const userId = registerRes.body.user.id as string;
    const token = registerRes.body.accessToken as string;
    createdUserIds.push(userId);

    // 2. Create project
    const projectRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `E2E Project ${uniqueSuffix}`,
        description: 'End-to-end integration test project',
      });
    expect(projectRes.status).toBe(201);
    const projectId = projectRes.body.project.id as string;
    createdProjectIds.push(projectId);

    // 3. Register API service
    const apiRes = await request(app)
      .post(`/api/v1/projects/${projectId}/apis`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Orders API',
        basePath: '/orders',
        description: 'Orders REST service',
      });
    expect(apiRes.status).toBe(201);
    const apiId = apiRes.body.api.id as string;
    createdApiIds.push(apiId);

    // 4. Upload v1.0.0 and v2.0.0 OpenAPI specifications
    const v1Res = await request(app)
      .post(`/api/v1/projects/${projectId}/apis/${apiId}/specifications`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        versionTag: 'v1.0.0',
        specFormat: 'YAML',
        rawSpecContent: E2E_SPEC_V1_YAML,
      });
    expect(v1Res.status).toBe(201);
    const v1Id = v1Res.body.version.id as string;

    const v2Res = await request(app)
      .post(`/api/v1/projects/${projectId}/apis/${apiId}/specifications`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        versionTag: 'v2.0.0',
        specFormat: 'YAML',
        rawSpecContent: E2E_SPEC_V2_YAML,
      });
    expect(v2Res.status).toBe(201);
    const v2Id = v2Res.body.version.id as string;

    // 5. Register a consumer service and link it to the DELETE /orders endpoint.
    const consumerRes = await request(app)
      .post(`/api/v1/projects/${projectId}/consumers`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Order Admin Portal',
        ownerTeam: 'Admin Team',
        contactEmail: 'admin@qyberon.test',
      });
    expect(consumerRes.status).toBe(201);
    const consumerId = consumerRes.body.consumer.id as string;

    const depRes = await request(app)
      .post(`/api/v1/projects/${projectId}/consumers/${consumerId}/dependencies`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        apiServiceId: apiId,
        httpMethod: 'DELETE',
        endpointPath: '/orders',
        notes: 'Bulk order cleanup button',
      });
    expect(depRes.status).toBe(201);

    // 6. Run the real oasdiff comparison and save the DiffComparison and ImpactFindings records.
    const diffRes = await request(app)
      .post(`/api/v1/projects/${projectId}/apis/${apiId}/changes`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        baseVersionId: v1Id,
        targetVersionId: v2Id,
      });
    expect(diffRes.status).toBe(201);
    expect(diffRes.body.comparison.status).toBe('COMPLETED');
    expect(diffRes.body.comparison.summaryJson.hasBreakingChanges).toBe(true);
    expect(diffRes.body.findings.length).toBeGreaterThanOrEqual(3);
    const comparisonId = diffRes.body.comparison.id as string;

    // 7. Get the report showing which downstream services are affected.
    const impactRes = await request(app)
      .get(`/api/v1/projects/${projectId}/apis/${apiId}/changes/${comparisonId}/impact`)
      .set('Authorization', `Bearer ${token}`);
    expect(impactRes.status).toBe(200);
    expect(impactRes.body.summary.breakingFindings).toBeGreaterThanOrEqual(1);
    expect(impactRes.body.summary.affectedConsumersCount).toBe(1);
    expect(impactRes.body.summary.totalAffectedSubscriptions).toBe(1);
    expect(impactRes.body.impactedConsumers[0]).toMatchObject({
      consumerId,
      name: 'Order Admin Portal',
      highestSeverity: 'BREAKING',
    });
  });
});
