import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { SsrfValidationOptions, validateSafeOutboundUrl } from '../../utils/ssrf';
import { CreateNotificationChannelInput, NotificationEventType } from './notifications.schema';

const DEFAULT_WEBHOOK_TIMEOUT_MS = 5000;

export type NotificationStatusName = 'SENT' | 'FAILED';

export interface NotificationChannelRecord {
  id: string;
  projectId: string;
  name: string;
  webhookUrl: string;
  eventTypes: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationDeliveryRecord {
  id: string;
  channelId: string;
  projectId: string;
  eventType: string;
  payloadJson: Prisma.JsonValue | Record<string, unknown>;
  status: NotificationStatusName;
  httpStatusCode: number | null;
  errorMessage: string | null;
  sentAt: Date;
}

export interface WebhookSendResult {
  ok: boolean;
  statusCode: number | null;
  errorMessage?: string;
}

export type WebhookSenderFn = (
  url: string,
  payload: unknown,
  timeoutMs: number
) => Promise<WebhookSendResult>;

export interface NotificationsRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  findChannelByNameAndProject(
    projectId: string,
    name: string
  ): Promise<NotificationChannelRecord | null>;
  createChannel(data: {
    projectId: string;
    name: string;
    webhookUrl: string;
    eventTypes: string[];
    isActive: boolean;
  }): Promise<NotificationChannelRecord>;
  findAllChannelsByProject(projectId: string): Promise<NotificationChannelRecord[]>;
  findActiveChannelsByEvent(
    projectId: string,
    eventType: NotificationEventType
  ): Promise<NotificationChannelRecord[]>;
  findChannelByIdAndProject(
    channelId: string,
    projectId: string
  ): Promise<NotificationChannelRecord | null>;
  deleteChannel(channelId: string): Promise<void>;
  createDelivery(data: {
    channelId: string;
    projectId: string;
    eventType: string;
    payload: Record<string, unknown>;
    status: NotificationStatusName;
    httpStatusCode: number | null;
    errorMessage: string | null;
  }): Promise<NotificationDeliveryRecord>;
  findAllDeliveriesByProject(projectId: string): Promise<NotificationDeliveryRecord[]>;
}

export type CreateNotificationChannelServiceInput = Omit<
  CreateNotificationChannelInput,
  'isActive'
> & {
  isActive?: boolean;
};

export interface NotificationsService {
  createChannel(
    userId: string,
    projectId: string,
    input: CreateNotificationChannelServiceInput
  ): Promise<NotificationChannelRecord>;
  listChannels(userId: string, projectId: string): Promise<NotificationChannelRecord[]>;
  deleteChannel(userId: string, projectId: string, channelId: string): Promise<void>;
  sendTestDelivery(
    userId: string,
    projectId: string,
    channelId: string
  ): Promise<NotificationDeliveryRecord>;
  listDeliveries(userId: string, projectId: string): Promise<NotificationDeliveryRecord[]>;
  dispatchProjectEvent(
    projectId: string,
    eventType: NotificationEventType,
    payload: Record<string, unknown>
  ): Promise<NotificationDeliveryRecord[]>;
}

export interface NotificationsServiceDependencies {
  notificationsRepository?: NotificationsRepository;
  webhookSender?: WebhookSenderFn;
  ssrfOptions?: SsrfValidationOptions;
}

function toInputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function defaultWebhookSender(
  url: string,
  payload: unknown,
  timeoutMs: number
): Promise<WebhookSendResult> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'QYBERON-Webhook/1.0',
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });

    return {
      ok: response.ok,
      statusCode: response.status,
      ...(response.ok ? {} : { errorMessage: `Webhook receiver returned HTTP ${response.status}` }),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Webhook delivery failed';
    return {
      ok: false,
      statusCode: null,
      errorMessage: message,
    };
  }
}

// Create a database repository for notification channels and delivery records.
function createPrismaNotificationsRepository(): NotificationsRepository {
  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      const project = await getPrismaClient().project.findFirst({
        where: { id: projectId, ownerId: userId },
        select: { id: true },
      });
      return project !== null;
    },

    async findChannelByNameAndProject(
      projectId: string,
      name: string
    ): Promise<NotificationChannelRecord | null> {
      return getPrismaClient().notificationChannel.findFirst({
        where: { projectId, name },
      });
    },

    async createChannel(data): Promise<NotificationChannelRecord> {
      return getPrismaClient().notificationChannel.create({ data });
    },

    async findAllChannelsByProject(projectId: string): Promise<NotificationChannelRecord[]> {
      return getPrismaClient().notificationChannel.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findActiveChannelsByEvent(
      projectId: string,
      eventType: NotificationEventType
    ): Promise<NotificationChannelRecord[]> {
      return getPrismaClient().notificationChannel.findMany({
        where: {
          projectId,
          isActive: true,
          eventTypes: { has: eventType },
        },
      });
    },

    async findChannelByIdAndProject(
      channelId: string,
      projectId: string
    ): Promise<NotificationChannelRecord | null> {
      return getPrismaClient().notificationChannel.findFirst({
        where: { id: channelId, projectId },
      });
    },

    async deleteChannel(channelId: string): Promise<void> {
      await getPrismaClient().notificationChannel.delete({
        where: { id: channelId },
      });
    },

    async createDelivery(data): Promise<NotificationDeliveryRecord> {
      return getPrismaClient().notificationDelivery.create({
        data: {
          channelId: data.channelId,
          projectId: data.projectId,
          eventType: data.eventType,
          payloadJson: toInputJson(data.payload),
          status: data.status,
          httpStatusCode: data.httpStatusCode,
          errorMessage: data.errorMessage,
        },
      });
    },

    async findAllDeliveriesByProject(projectId: string): Promise<NotificationDeliveryRecord[]> {
      return getPrismaClient().notificationDelivery.findMany({
        where: { projectId },
        orderBy: { sentAt: 'desc' },
      });
    },
  };
}

// Create the notification service with SSRF protection and delivery logs.
export function createNotificationsService(
  dependencies: NotificationsServiceDependencies = {}
): NotificationsService {
  const repository =
    dependencies.notificationsRepository ?? createPrismaNotificationsRepository();
  const webhookSender = dependencies.webhookSender ?? defaultWebhookSender;
  const ssrfOptions = dependencies.ssrfOptions ?? {};

  async function ensureProjectAccess(userId: string, projectId: string): Promise<void> {
    const hasAccess = await repository.projectBelongsToUser(projectId, userId);
    if (!hasAccess) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }
  }

  async function deliverToChannel(
    channel: NotificationChannelRecord,
    eventType: string,
    payload: Record<string, unknown>
  ): Promise<NotificationDeliveryRecord> {
    let status: NotificationStatusName = 'FAILED';
    let httpStatusCode: number | null = null;
    let errorMessage: string | null = null;

    try {
      await validateSafeOutboundUrl(channel.webhookUrl, ssrfOptions);
      const sendResult = await webhookSender(
        channel.webhookUrl,
        payload,
        DEFAULT_WEBHOOK_TIMEOUT_MS
      );
      status = sendResult.ok ? 'SENT' : 'FAILED';
      httpStatusCode = sendResult.statusCode;
      errorMessage = sendResult.errorMessage ?? null;
    } catch (err: unknown) {
      status = 'FAILED';
      errorMessage = err instanceof Error ? err.message : 'Outbound webhook blocked or failed';
    }

    return repository.createDelivery({
      channelId: channel.id,
      projectId: channel.projectId,
      eventType,
      payload,
      status,
      httpStatusCode,
      errorMessage,
    });
  }

  return {
    async createChannel(
      userId: string,
      projectId: string,
      input: CreateNotificationChannelServiceInput
    ): Promise<NotificationChannelRecord> {
      await ensureProjectAccess(userId, projectId);
      await validateSafeOutboundUrl(input.webhookUrl, ssrfOptions);

      const duplicate = await repository.findChannelByNameAndProject(projectId, input.name);
      if (duplicate) {
        throw new AppError(
          'A notification channel with this name already exists in this project',
          409,
          'CHANNEL_NAME_CONFLICT'
        );
      }

      try {
        return await repository.createChannel({
          projectId,
          name: input.name,
          webhookUrl: input.webhookUrl,
          eventTypes: input.eventTypes,
          isActive: input.isActive ?? true,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A notification channel with this name already exists in this project',
            409,
            'CHANNEL_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listChannels(userId: string, projectId: string): Promise<NotificationChannelRecord[]> {
      await ensureProjectAccess(userId, projectId);
      const channels = await repository.findAllChannelsByProject(projectId);
      return [...channels].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },

    async deleteChannel(userId: string, projectId: string, channelId: string): Promise<void> {
      await ensureProjectAccess(userId, projectId);
      const existing = await repository.findChannelByIdAndProject(channelId, projectId);
      if (!existing) {
        throw new AppError('Notification channel not found', 404, 'CHANNEL_NOT_FOUND');
      }

      await repository.deleteChannel(channelId);
    },

    async sendTestDelivery(
      userId: string,
      projectId: string,
      channelId: string
    ): Promise<NotificationDeliveryRecord> {
      await ensureProjectAccess(userId, projectId);
      const channel = await repository.findChannelByIdAndProject(channelId, projectId);
      if (!channel) {
        throw new AppError('Notification channel not found', 404, 'CHANNEL_NOT_FOUND');
      }

      const payload: Record<string, unknown> = {
        eventType: 'TEST_NOTIFICATION',
        projectId,
        channelId: channel.id,
        channelName: channel.name,
        message: 'Test webhook delivery from QYBERON',
        timestamp: new Date().toISOString(),
      };

      return deliverToChannel(channel, 'TEST_NOTIFICATION', payload);
    },

    async listDeliveries(
      userId: string,
      projectId: string
    ): Promise<NotificationDeliveryRecord[]> {
      await ensureProjectAccess(userId, projectId);
      const deliveries = await repository.findAllDeliveriesByProject(projectId);
      return [...deliveries].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
    },

    async dispatchProjectEvent(
      projectId: string,
      eventType: NotificationEventType,
      payload: Record<string, unknown>
    ): Promise<NotificationDeliveryRecord[]> {
      const channels = await repository.findActiveChannelsByEvent(projectId, eventType);
      if (channels.length === 0) {
        return [];
      }

      const deliveries = await Promise.all(
        channels.map((channel) =>
          deliverToChannel(channel, eventType, {
            eventType,
            projectId,
            ...payload,
            timestamp: new Date().toISOString(),
          })
        )
      );

      return deliveries;
    },
  };
}
