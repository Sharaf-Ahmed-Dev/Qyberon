import { z } from 'zod';

export const NOTIFICATION_EVENT_TYPES = [
  'BREAKING_CHANGE',
  'COMPATIBILITY_FAILED',
  'MONITOR_DOWN',
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

// Check that projectId and channelId are valid UUIDs.
export const notificationsProjectParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
});

export const notificationChannelParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  channelId: z.string().uuid('Invalid channel ID'),
});

// Check the details when creating a project's webhook notification channel.
export const createNotificationChannelSchema = z.object({
  name: z
    .string({ required_error: 'Channel name is required' })
    .trim()
    .min(2, 'Channel name must be at least 2 characters long')
    .max(100, 'Channel name must be at most 100 characters long'),
  webhookUrl: z
    .string({ required_error: 'Webhook URL is required' })
    .trim()
    .url('Webhook URL must be a valid URL')
    .max(500, 'Webhook URL must be at most 500 characters long'),
  eventTypes: z
    .array(
      z.enum(NOTIFICATION_EVENT_TYPES, {
        errorMap: () => ({
          message:
            'Event type must be BREAKING_CHANGE, COMPATIBILITY_FAILED, or MONITOR_DOWN',
        }),
      })
    )
    .min(1, 'At least one event type is required')
    .transform((items) => Array.from(new Set(items))),
  isActive: z.boolean().default(true),
});

export type CreateNotificationChannelInput = z.infer<typeof createNotificationChannelSchema>;
