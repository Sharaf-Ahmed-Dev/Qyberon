import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import {
  createNotificationsService,
  NotificationChannelRecord,
  NotificationDeliveryRecord,
  NotificationsRepository,
} from '../src/modules/notifications/notifications.service';
import { signAccessToken } from '../src/utils/jwt';
import { DnsLookupFn, validateSafeOutboundUrl } from '../src/utils/ssrf';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

const publicDnsLookup: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

function createInMemoryNotificationsRepository(ownedProjects: Array<{ id: string; ownerId: string }>): NotificationsRepository {
  const channels: NotificationChannelRecord[] = [];
  const deliveries: NotificationDeliveryRecord[] = [];

  return {
    async projectBelongsToUser(projectId, userId) {
      return ownedProjects.some((p) => p.id === projectId && p.ownerId === userId);
    },
    async findChannelByNameAndProject(projectId, name) {
      return channels.find((c) => c.projectId === projectId && c.name === name) ?? null;
    },
    async createChannel(data) {
      const now = new Date();
      const created: NotificationChannelRecord = {
        id: crypto.randomUUID(),
        projectId: data.projectId,
        name: data.name,
        webhookUrl: data.webhookUrl,
        eventTypes: data.eventTypes,
        isActive: data.isActive,
        createdAt: now,
        updatedAt: now,
      };
      channels.push(created);
      return created;
    },
    async findAllChannelsByProject(projectId) {
      return channels.filter((c) => c.projectId === projectId);
    },
    async findActiveChannelsByEvent(projectId, eventType) {
      return channels.filter(
        (c) => c.projectId === projectId && c.isActive && c.eventTypes.includes(eventType)
      );
    },
    async findChannelByIdAndProject(channelId, projectId) {
      return channels.find((c) => c.id === channelId && c.projectId === projectId) ?? null;
    },
    async deleteChannel(channelId) {
      const index = channels.findIndex((c) => c.id === channelId);
      if (index !== -1) {
        channels.splice(index, 1);
      }
    },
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
    async findAllDeliveriesByProject(projectId) {
      return deliveries.filter((d) => d.projectId === projectId);
    },
  };
}

describe('SSRF protection utility (validateSafeOutboundUrl)', () => {
  it('allows public HTTPS and HTTP URLs when public DNS resolves safely', async () => {
    const parsed = await validateSafeOutboundUrl('https://hooks.example.com/qyberon', {
      allowHttp: false,
      dnsLookup: publicDnsLookup,
    });
    expect(parsed.hostname).toBe('hooks.example.com');
  });

  it('blocks localhost, loopback, private RFC1918, CGNAT, and cloud metadata IPs', async () => {
    const blockedUrls = [
      'http://localhost:8080/hook',
      'http://internal.local/hook',
      'http://127.0.0.1:4000/hook',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5/hook',
      'http://172.16.5.10/hook',
      'http://192.168.1.50/hook',
      'http://100.64.0.1/hook',
      'http://[::1]:8080/hook',
      'http://[::ffff:127.0.0.1]/hook',
    ];

    for (const url of blockedUrls) {
      await expect(
        validateSafeOutboundUrl(url, { allowHttp: true, dnsLookup: publicDnsLookup })
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'UNSAFE_URL',
      });
    }
  });

  it('blocks hostnames whose DNS resolves to a private IP address and enforces HTTPS when allowHttp is false', async () => {
    await expect(
      validateSafeOutboundUrl('https://rebind.example.com/hook', {
        allowHttp: true,
        dnsLookup: async () => [{ address: '10.0.0.5', family: 4 }],
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'UNSAFE_URL',
    });

    await expect(
      validateSafeOutboundUrl('http://public.example.com/hook', {
        allowHttp: false,
        dnsLookup: publicDnsLookup,
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'UNSAFE_URL',
    });
  });
});

describe('Notifications routes (/api/v1/projects/:projectId/notifications)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const projectAId = crypto.randomUUID();

  let userAToken = '';
  let userBToken = '';
  let app = createApp();
  let sentRequests: Array<{ url: string; payload: unknown }> = [];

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
    sentRequests = [];
    const notificationsService = createNotificationsService({
      notificationsRepository: createInMemoryNotificationsRepository([
        { id: projectAId, ownerId: userAId },
      ]),
      ssrfOptions: { allowHttp: true, dnsLookup: publicDnsLookup },
      webhookSender: async (url, payload) => {
        sentRequests.push({ url, payload });
        return { ok: true, statusCode: 200 };
      },
    });
    app = createApp({ notificationsService });
  });

  it('creates, lists, tests, logs delivery history, and deletes webhook channels', async () => {
    const createRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/notifications/channels`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Slack Alerts',
        webhookUrl: 'https://hooks.example.com/services/123',
        eventTypes: ['BREAKING_CHANGE', 'MONITOR_DOWN'],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.channel).toMatchObject({
      projectId: projectAId,
      name: 'Slack Alerts',
      webhookUrl: 'https://hooks.example.com/services/123',
      eventTypes: ['BREAKING_CHANGE', 'MONITOR_DOWN'],
      isActive: true,
    });
    const channelId = createRes.body.channel.id as string;

    const duplicate = await request(app)
      .post(`/api/v1/projects/${projectAId}/notifications/channels`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Slack Alerts',
        webhookUrl: 'https://hooks.example.com/services/456',
        eventTypes: ['MONITOR_DOWN'],
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CHANNEL_NAME_CONFLICT');

    const listChannels = await request(app)
      .get(`/api/v1/projects/${projectAId}/notifications/channels`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(listChannels.status).toBe(200);
    expect(listChannels.body.channels).toHaveLength(1);

    const testDelivery = await request(app)
      .post(`/api/v1/projects/${projectAId}/notifications/channels/${channelId}/test`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(testDelivery.status).toBe(200);
    expect(testDelivery.body.delivery).toMatchObject({
      channelId,
      eventType: 'TEST_NOTIFICATION',
      status: 'SENT',
      httpStatusCode: 200,
    });
    expect(sentRequests).toHaveLength(1);

    const deliveries = await request(app)
      .get(`/api/v1/projects/${projectAId}/notifications/deliveries`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deliveries.status).toBe(200);
    expect(deliveries.body.deliveries).toHaveLength(1);

    const deleteRes = await request(app)
      .delete(`/api/v1/projects/${projectAId}/notifications/channels/${channelId}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(deleteRes.status).toBe(204);
  });

  it('rejects SSRF webhook URLs (400), unauthenticated access (401), and cross-user access (404)', async () => {
    const unsafeWebhook = await request(app)
      .post(`/api/v1/projects/${projectAId}/notifications/channels`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Metadata Hook',
        webhookUrl: 'http://169.254.169.254/latest/meta-data',
        eventTypes: ['MONITOR_DOWN'],
      });
    expect(unsafeWebhook.status).toBe(400);
    expect(unsafeWebhook.body.error.code).toBe('UNSAFE_URL');

    const unauth = await request(app).get(
      `/api/v1/projects/${projectAId}/notifications/channels`
    );
    expect(unauth.status).toBe(401);

    const crossUser = await request(app)
      .get(`/api/v1/projects/${projectAId}/notifications/channels`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  it('defaults isActive to true when omitted and preserves explicit isActive: false', async () => {
    const directService = createNotificationsService({
      notificationsRepository: createInMemoryNotificationsRepository([
        { id: projectAId, ownerId: userAId },
      ]),
      ssrfOptions: { allowHttp: true, dnsLookup: publicDnsLookup },
    });

    const createdDefault = await directService.createChannel(userAId, projectAId, {
      name: 'Direct Default Channel',
      webhookUrl: 'https://hooks.example.com/services/default',
      eventTypes: ['BREAKING_CHANGE'],
    });
    expect(createdDefault.isActive).toBe(true);

    const disabledRes = await request(app)
      .post(`/api/v1/projects/${projectAId}/notifications/channels`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Disabled Channel',
        webhookUrl: 'https://hooks.example.com/services/disabled',
        eventTypes: ['MONITOR_DOWN'],
        isActive: false,
      });
    expect(disabledRes.status).toBe(201);
    expect(disabledRes.body.channel.isActive).toBe(false);
  });
});
