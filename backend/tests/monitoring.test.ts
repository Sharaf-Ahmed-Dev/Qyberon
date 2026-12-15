import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import { EnvironmentName } from '../src/modules/apis/apis.schema';
import {
  createMonitoringService,
  HttpProbeFn,
  MonitorCheckResultRecord,
  MonitoringRepository,
  MonitorTargetRecord,
} from '../src/modules/monitoring/monitoring.service';
import {
  createNotificationsService,
  NotificationChannelRecord,
  NotificationDeliveryRecord,
  NotificationsRepository,
} from '../src/modules/notifications/notifications.service';
import { signAccessToken } from '../src/utils/jwt';
import { DnsLookupFn } from '../src/utils/ssrf';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

const publicDnsLookup: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

interface OwnedApiEnvRef {
  projectId: string;
  ownerId: string;
  apiId: string;
  environments: Partial<Record<EnvironmentName, string>>;
}

function createInMemoryMonitoringRepository(apis: OwnedApiEnvRef[]): MonitoringRepository {
  const monitors: MonitorTargetRecord[] = [];
  const results: MonitorCheckResultRecord[] = [];

  return {
    async projectBelongsToUser(projectId, userId) {
      return apis.some((a) => a.projectId === projectId && a.ownerId === userId);
    },
    async apiBelongsToProject(apiId, projectId) {
      return apis.some((a) => a.apiId === apiId && a.projectId === projectId);
    },
    async findEnvironmentBaseUrl(apiServiceId, environment) {
      const api = apis.find((a) => a.apiId === apiServiceId);
      return api?.environments[environment] ?? null;
    },
    async findMonitorByNameAndApi(apiServiceId, name) {
      return monitors.find((m) => m.apiServiceId === apiServiceId && m.name === name) ?? null;
    },
    async createMonitor(data) {
      const now = new Date();
      const created: MonitorTargetRecord = {
        id: crypto.randomUUID(),
        apiServiceId: data.apiServiceId,
        name: data.name,
        environment: data.environment,
        endpointPath: data.endpointPath,
        httpMethod: data.httpMethod,
        expectedStatusCode: data.expectedStatusCode,
        timeoutMs: data.timeoutMs,
        intervalSeconds: data.intervalSeconds,
        isActive: data.isActive,
        createdAt: now,
        updatedAt: now,
      };
      monitors.push(created);
      return created;
    },
    async findAllMonitorsByApi(apiServiceId) {
      return monitors.filter((m) => m.apiServiceId === apiServiceId);
    },
    async findMonitorByIdAndApi(monitorId, apiServiceId) {
      return monitors.find((m) => m.id === monitorId && m.apiServiceId === apiServiceId) ?? null;
    },
    async deleteMonitor(monitorId) {
      const idx = monitors.findIndex((m) => m.id === monitorId);
      if (idx !== -1) {
        monitors.splice(idx, 1);
      }
    },
    async createCheckResult(data) {
      const created: MonitorCheckResultRecord = {
        id: crypto.randomUUID(),
        targetId: data.targetId,
        apiServiceId: data.apiServiceId,
        status: data.status,
        httpStatusCode: data.httpStatusCode,
        responseTimeMs: data.responseTimeMs,
        errorMessage: data.errorMessage,
        checkedAt: new Date(),
      };
      results.push(created);
      return created;
    },
    async findCheckResultsByMonitor(targetId, apiServiceId) {
      return results.filter((r) => r.targetId === targetId && r.apiServiceId === apiServiceId);
    },
  };
}

function createNotificationsRepoForMonitorTests(
  projectId: string,
  ownerId: string
): { repo: NotificationsRepository; deliveries: NotificationDeliveryRecord[] } {
  const channels: NotificationChannelRecord[] = [
    {
      id: crypto.randomUUID(),
      projectId,
      name: 'Ops Webhook',
      webhookUrl: 'https://ops.example.com/webhook',
      eventTypes: ['MONITOR_DOWN'],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  const deliveries: NotificationDeliveryRecord[] = [];

  const repo: NotificationsRepository = {
    async projectBelongsToUser(pId, uId) {
      return pId === projectId && uId === ownerId;
    },
    async findChannelByNameAndProject() {
      return null;
    },
    async createChannel() {
      return channels[0];
    },
    async findAllChannelsByProject() {
      return channels;
    },
    async findActiveChannelsByEvent(pId, eventType) {
      return channels.filter(
        (c) => c.projectId === pId && c.isActive && c.eventTypes.includes(eventType)
      );
    },
    async findChannelByIdAndProject() {
      return null;
    },
    async deleteChannel() { },
    async createDelivery(data) {
      const created: NotificationDeliveryRecord = {
        id: crypto.randomUUID(),
        channelId: data.channelId,
        projectId: data.projectId,
        eventType: data.eventType,
        payloadJson: data.payload,
        status: data.status,
        httpStatusCode: data.httpStatusCode,
        errorMessage: data.errorMessage,
        sentAt: new Date(),
      };
      deliveries.push(created);
      return created;
    },
    async findAllDeliveriesByProject() {
      return deliveries;
    },
  };

  return { repo, deliveries };
}

describe('Monitoring routes (/api/v1/projects/:projectId/apis/:apiId/monitors)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();
  const apiAId = crypto.randomUUID();
  const unsafeApiId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();
  let probeHandler: HttpProbeFn = async () => ({ statusCode: 200, responseTimeMs: 42 });
  let deliveriesStore: NotificationDeliveryRecord[] = [];
  let dispatchedWebhooks: Array<{ url: string; payload: unknown }> = [];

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
    probeHandler = async () => ({ statusCode: 200, responseTimeMs: 42 });
    dispatchedWebhooks = [];

    const notifSetup = createNotificationsRepoForMonitorTests(projectAId, userAId);
    deliveriesStore = notifSetup.deliveries;

    const notificationsService = createNotificationsService({
      notificationsRepository: notifSetup.repo,
      ssrfOptions: { allowHttp: true, dnsLookup: publicDnsLookup },
      webhookSender: async (url, payload) => {
        dispatchedWebhooks.push({ url, payload });
        return { ok: true, statusCode: 200 };
      },
    });

    const monitoringService = createMonitoringService({
      monitoringRepository: createInMemoryMonitoringRepository([
        {
          projectId: projectAId,
          ownerId: userAId,
          apiId: apiAId,
          environments: {
            PROD: 'https://api.example.com/v1',
          },
        },
        {
          projectId: projectAId,
          ownerId: userAId,
          apiId: unsafeApiId,
          environments: {
            DEV: 'http://127.0.0.1:8080',
            STAGING: 'http://169.254.169.254',
            PROD: 'http://10.0.0.5',
          },
        },
      ]),
      ssrfOptions: { allowHttp: true, dnsLookup: publicDnsLookup },
      httpProbe: (url, method, timeoutMs) => probeHandler(url, method, timeoutMs),
      onMonitorDown: async (projectId, payload) => {
        await notificationsService.dispatchProjectEvent(projectId, 'MONITOR_DOWN', payload);
      },
    });

    app = createApp({ monitoringService, notificationsService });
  });

  it('creates monitors, executes UP and DOWN checks, triggers MONITOR_DOWN alerts, and reads results', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Prod Health Check',
        environment: 'PROD',
        endpointPath: '/health',
        httpMethod: 'GET',
        expectedStatusCode: 200,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.monitor).toMatchObject({
      apiServiceId: apiAId,
      name: 'Prod Health Check',
      environment: 'PROD',
      endpointPath: '/health',
      httpMethod: 'GET',
      expectedStatusCode: 200,
    });
    const monitorId = createRes.body.monitor.id as string;

    // Duplicate monitor name -> 409 Conflict.
    const dupRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Prod Health Check', environment: 'PROD' });
    expect(dupRes.status).toBe(409);

    // 1. Healthy UP check -> does not trigger MONITOR_DOWN notification.
    let probedUrl = '';
    probeHandler = async (url) => {
      probedUrl = url;
      return { statusCode: 200, responseTimeMs: 35 };
    };

    const upCheck = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors/${monitorId}/check`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(upCheck.status).toBe(201);
    expect(probedUrl).toBe('https://api.example.com/v1/health');
    expect(upCheck.body.result).toMatchObject({
      status: 'UP',
      httpStatusCode: 200,
      responseTimeMs: 35,
    });
    expect(dispatchedWebhooks).toHaveLength(0);

    // 2. Failing DOWN check -> triggers automatic MONITOR_DOWN webhook delivery.
    probeHandler = async () => ({ statusCode: 503, responseTimeMs: 120 });

    const downCheck = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors/${monitorId}/check`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(downCheck.status).toBe(201);
    expect(downCheck.body.result).toMatchObject({
      status: 'DOWN',
      httpStatusCode: 503,
      responseTimeMs: 120,
    });
    expect(dispatchedWebhooks).toHaveLength(1);
    expect(deliveriesStore).toHaveLength(1);
    expect(deliveriesStore[0]).toMatchObject({
      eventType: 'MONITOR_DOWN',
      status: 'SENT',
    });

    const resultsRes = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors/${monitorId}/results`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(resultsRes.status).toBe(200);
    expect(resultsRes.body.results).toHaveLength(2);

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors/${monitorId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteRes.status).toBe(204);
  });

  it('blocks SSRF target URLs (127.0.0.1, 169.254.169.254, 10.0.0.5) before making HTTP requests', async () => {
    for (const environment of ['DEV', 'STAGING', 'PROD'] as const) {
      const monitorRes = await request(app)
        .post(`/api/v1/projects/${projectAId}/apis/${unsafeApiId}/monitors`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ name: `Monitor ${environment}`, environment });
      const monitorId = monitorRes.body.monitor.id as string;

      const checkRes = await request(app)
        .post(`/api/v1/projects/${projectAId}/apis/${unsafeApiId}/monitors/${monitorId}/check`)
        .set('Authorization', `Bearer ${userAToken}`);
      expect(checkRes.status).toBe(400);
      expect(checkRes.body.error.code).toBe('UNSAFE_URL');
    }
  });

  it('enforces environment config checks (400), authentication (401), and cross-user isolation (404)', async () => {
    const missingEnvMonitor = await request(app)
      .post(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Staging Check', environment: 'STAGING' });

    const missingEnvCheck = await request(app)
      .post(
        `/api/v1/projects/${projectAId}/apis/${apiAId}/monitors/${missingEnvMonitor.body.monitor.id}/check`
      )
      .set('Authorization', `Bearer ${userAToken}`);
    expect(missingEnvCheck.status).toBe(400);
    expect(missingEnvCheck.body.error.code).toBe('ENVIRONMENT_NOT_CONFIGURED');

    const unauth = await request(app).get(
      `/api/v1/projects/${projectAId}/apis/${apiAId}/monitors`
    );
    expect(unauth.status).toBe(401);

    const crossUser = await request(app)
      .get(`/api/v1/projects/${projectAId}/apis/${apiAId}/monitors`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('PROJECT_NOT_FOUND');
  });
});
