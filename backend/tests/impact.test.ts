import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { ComparisonResult, ImpactFindingRecord } from '../src/modules/changes/changes.service';
import {
  ApiSubscriptionRecord,
  createImpactService,
  doesFindingMatchSubscription,
  ImpactRepository,
} from '../src/modules/impact/impact.service';
import { signAccessToken } from '../src/utils/jwt';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

interface OwnedApiRef {
  projectId: string;
  ownerId: string;
  apiId: string;
}

function createInMemoryImpactRepository(
  ownedApis: OwnedApiRef[],
  comparisons: ComparisonResult[],
  subscriptionsByApi: Record<string, ApiSubscriptionRecord[]>
): ImpactRepository {
  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      return ownedApis.some((item) => item.projectId === projectId && item.ownerId === userId);
    },
    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      return ownedApis.some((item) => item.apiId === apiId && item.projectId === projectId);
    },
    async findComparisonWithFindings(
      comparisonId: string,
      apiServiceId: string
    ): Promise<ComparisonResult | null> {
      return (
        comparisons.find(
          (item) =>
            item.comparison.id === comparisonId &&
            item.comparison.apiServiceId === apiServiceId
        ) ?? null
      );
    },
    async findApiSubscriptions(apiServiceId: string): Promise<ApiSubscriptionRecord[]> {
      return subscriptionsByApi[apiServiceId] ?? [];
    },
  };
}

describe('doesFindingMatchSubscription', () => {
  it('matches normalized endpoint paths and exact or ALL HTTP methods', () => {
    expect(
      doesFindingMatchSubscription(
        { endpointPath: '/orders/', httpMethod: 'get' },
        { endpointPath: '/orders', httpMethod: 'GET' }
      )
    ).toBe(true);

    expect(
      doesFindingMatchSubscription(
        { endpointPath: '/orders', httpMethod: 'ALL' },
        { endpointPath: '/orders', httpMethod: 'POST' }
      )
    ).toBe(true);

    expect(
      doesFindingMatchSubscription(
        { endpointPath: '/orders', httpMethod: 'DELETE' },
        { endpointPath: '/orders', httpMethod: 'GET' }
      )
    ).toBe(false);

    expect(
      doesFindingMatchSubscription(
        { endpointPath: '/payments', httpMethod: 'GET' },
        { endpointPath: '/orders', httpMethod: 'GET' }
      )
    ).toBe(false);
  });
});

describe('Impact route (GET /api/v1/projects/:projectId/apis/:apiId/changes/:comparisonId/impact)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();
  const comparisonId = crypto.randomUUID();

  const checkoutConsumerId = crypto.randomUUID();
  const analyticsConsumerId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();

  const findings: ImpactFindingRecord[] = [
    {
      id: crypto.randomUUID(),
      comparisonId,
      severity: 'BREAKING',
      changeType: 'api-path-removed',
      endpointPath: '/orders',
      httpMethod: 'DELETE',
      description: 'DELETE /orders was removed',
      createdAt: new Date(),
    },
    {
      id: crypto.randomUUID(),
      comparisonId,
      severity: 'WARNING',
      changeType: 'request-parameter-deprecated',
      endpointPath: '/orders',
      httpMethod: 'GET',
      description: 'Query parameter includeItems deprecated',
      createdAt: new Date(),
    },
    {
      id: crypto.randomUUID(),
      comparisonId,
      severity: 'INFO',
      changeType: 'response-property-added',
      endpointPath: '/orders/{id}',
      httpMethod: 'GET',
      description: 'Added trackingCode to response',
      createdAt: new Date(),
    },
    {
      id: crypto.randomUUID(),
      comparisonId,
      severity: 'BREAKING',
      changeType: 'response-property-removed',
      endpointPath: '/refunds',
      httpMethod: 'POST',
      description: 'POST /refunds removed field legacyId',
      createdAt: new Date(),
    },
  ];

  const comparisonResult: ComparisonResult = {
    comparison: {
      id: comparisonId,
      apiServiceId: apiAId,
      baseVersionId: crypto.randomUUID(),
      targetVersionId: crypto.randomUUID(),
      status: 'COMPLETED',
      summaryJson: {
        totalChanges: 4,
        breakingCount: 2,
        warningCount: 1,
        infoCount: 1,
        hasBreakingChanges: true,
      },
      createdAt: new Date(),
    },
    findings,
  };

  const subscriptions: ApiSubscriptionRecord[] = [
    {
      dependencyId: crypto.randomUUID(),
      consumerServiceId: analyticsConsumerId,
      consumerName: 'Analytics Worker',
      ownerTeam: 'Data Team',
      contactEmail: 'data@example.com',
      httpMethod: 'GET',
      endpointPath: '/orders/{id}',
      notes: 'Reads order details',
    },
    {
      dependencyId: crypto.randomUUID(),
      consumerServiceId: checkoutConsumerId,
      consumerName: 'Checkout App',
      ownerTeam: 'Checkout Team',
      contactEmail: 'checkout@example.com',
      httpMethod: 'DELETE',
      endpointPath: '/orders',
      notes: 'Cancels pending orders',
    },
    {
      dependencyId: crypto.randomUUID(),
      consumerServiceId: checkoutConsumerId,
      consumerName: 'Checkout App',
      ownerTeam: 'Checkout Team',
      contactEmail: 'checkout@example.com',
      httpMethod: 'GET',
      endpointPath: '/orders',
      notes: 'Lists user orders',
    },
    {
      dependencyId: crypto.randomUUID(),
      consumerServiceId: checkoutConsumerId,
      consumerName: 'Checkout App',
      ownerTeam: 'Checkout Team',
      contactEmail: 'checkout@example.com',
      httpMethod: 'GET',
      endpointPath: '/healthy-unchanged-endpoint',
      notes: null,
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
    const impactService = createImpactService({
      impactRepository: createInMemoryImpactRepository(
        [{ projectId: projectAId, ownerId: userAId, apiId: apiAId }],
        [comparisonResult],
        { [apiAId]: subscriptions }
      ),
    });
    app = createApp({ impactService });
  });

  it('calculates downstream blast radius, affected consumers, and unmapped breaking findings (200)', async () => {
    const response = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/changes/${comparisonId}/impact`
      )
      .set('Authorization', `Bearer ${userAToken}`);

    expect(response.status).toBe(200);
    expect(response.body.comparisonId).toBe(comparisonId);
    expect(response.body.apiServiceId).toBe(apiAId);
    expect(response.body.summary).toEqual({
      totalFindings: 4,
      breakingFindings: 2,
      affectedConsumersCount: 2,
      totalAffectedSubscriptions: 3,
    });

    // Consumers affected by breaking changes are shown first.
    expect(response.body.impactedConsumers).toHaveLength(2);
    expect(response.body.impactedConsumers[0]).toMatchObject({
      consumerId: checkoutConsumerId,
      name: 'Checkout App',
      highestSeverity: 'BREAKING',
      breakingCount: 1,
      warningCount: 1,
      infoCount: 0,
    });
    expect(response.body.impactedConsumers[0].affectedDependencies).toHaveLength(2);

    expect(response.body.impactedConsumers[1]).toMatchObject({
      consumerId: analyticsConsumerId,
      name: 'Analytics Worker',
      highestSeverity: 'INFO',
      breakingCount: 0,
      warningCount: 0,
      infoCount: 1,
    });

    // POST /refunds had a BREAKING change, but no consumer subscription was linked to it.
    expect(response.body.unmappedBreakingFindings).toHaveLength(1);
    expect(response.body.unmappedBreakingFindings[0]).toMatchObject({
      endpointPath: '/refunds',
      httpMethod: 'POST',
      severity: 'BREAKING',
    });
  });

  it('returns 404 when comparison does not exist, and enforces 401/404 isolation', async () => {
    const missingComparisonId = crypto.randomUUID();
    const notFound = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/changes/${missingComparisonId}/impact`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('COMPARISON_NOT_FOUND');

    const unauth = await request(app).get(
      `/api/v1/projects/${projectAId}/apis/${apiAId}/changes/${comparisonId}/impact`
    );
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED');

    const crossUser = await request(app)
      .get(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/changes/${comparisonId}/impact`
      )
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
