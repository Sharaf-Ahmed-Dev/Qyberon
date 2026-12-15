import { ConnectionOptions, JobsOptions, Queue } from 'bullmq';
import { getEnv } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import {
  COMPATIBILITY_RUN_JOB_NAME,
  CompatibilityRunJobData,
  DIFF_COMPARISON_JOB_NAME,
  DiffComparisonJobData,
  QUEUE_NAMES,
} from './queue.types';

export const DEFAULT_BULLMQ_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: 100,
  removeOnFail: 200,
};

export interface QueueLike<TData> {
  add(name: string, data: TData, opts?: JobsOptions): Promise<unknown>;
  close(): Promise<void>;
}

export interface QueueClient {
  isEnabled(): boolean;
  enqueueDiffComparisonJob(data: DiffComparisonJobData): Promise<void>;
  enqueueCompatibilityRunJob(data: CompatibilityRunJobData): Promise<void>;
  closeQueues(): Promise<void>;
}

export interface QueueClientOptions {
  enabled?: boolean;
  redisUrl?: string;
  createDiffQueue?: (connection: ConnectionOptions) => QueueLike<DiffComparisonJobData>;
  createCompatibilityQueue?: (connection: ConnectionOptions) => QueueLike<CompatibilityRunJobData>;
}

// Change a Redis URL (redis:// or rediss://) into BullMQ connection settings.
export function parseRedisConnectionOptions(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbSegment = parsed.pathname.replace('/', '').trim();
  const db = dbSegment.length > 0 ? Number(dbSegment) : undefined;

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(db !== undefined && !Number.isNaN(db) ? { db } : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

// Create a BullMQ queue client.
// Connect to Redis only when background workers are enabled.
export function createQueueClient(options: QueueClientOptions = {}): QueueClient {
  let diffQueue: QueueLike<DiffComparisonJobData> | null = null;
  let compatibilityQueue: QueueLike<CompatibilityRunJobData> | null = null;

  function resolveConfig(): { enabled: boolean; redisUrl?: string } {
    if (options.enabled !== undefined || options.redisUrl !== undefined) {
      return {
        enabled: options.enabled ?? false,
        redisUrl: options.redisUrl,
      };
    }

    const env = getEnv();
    return {
      enabled: env.ENABLE_BACKGROUND_WORKERS && Boolean(env.REDIS_URL),
      redisUrl: env.REDIS_URL,
    };
  }

  function ensureConnection(): ConnectionOptions {
    const config = resolveConfig();
    if (!config.enabled || !config.redisUrl) {
      throw new AppError(
        'Background workers are currently disabled',
        503,
        'WORKERS_DISABLED'
      );
    }

    return parseRedisConnectionOptions(config.redisUrl);
  }

  function getDiffQueue(): QueueLike<DiffComparisonJobData> {
    if (diffQueue) {
      return diffQueue;
    }

    const connection = ensureConnection();
    diffQueue = options.createDiffQueue
      ? options.createDiffQueue(connection)
      : new Queue<DiffComparisonJobData>(QUEUE_NAMES.DIFF_COMPARISONS, {
        connection,
        defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS,
      });

    return diffQueue;
  }

  function getCompatibilityQueue(): QueueLike<CompatibilityRunJobData> {
    if (compatibilityQueue) {
      return compatibilityQueue;
    }

    const connection = ensureConnection();
    compatibilityQueue = options.createCompatibilityQueue
      ? options.createCompatibilityQueue(connection)
      : new Queue<CompatibilityRunJobData>(QUEUE_NAMES.COMPATIBILITY_RUNS, {
        connection,
        defaultJobOptions: DEFAULT_BULLMQ_JOB_OPTIONS,
      });

    return compatibilityQueue;
  }

  return {
    isEnabled(): boolean {
      const config = resolveConfig();
      return config.enabled && Boolean(config.redisUrl);
    },

    async enqueueDiffComparisonJob(data: DiffComparisonJobData): Promise<void> {
      const queue = getDiffQueue();
      await queue.add(DIFF_COMPARISON_JOB_NAME, data, DEFAULT_BULLMQ_JOB_OPTIONS);
    },

    async enqueueCompatibilityRunJob(data: CompatibilityRunJobData): Promise<void> {
      const queue = getCompatibilityQueue();
      await queue.add(COMPATIBILITY_RUN_JOB_NAME, data, DEFAULT_BULLMQ_JOB_OPTIONS);
    },

    async closeQueues(): Promise<void> {
      const closers: Promise<void>[] = [];
      if (diffQueue) {
        closers.push(diffQueue.close());
        diffQueue = null;
      }
      if (compatibilityQueue) {
        closers.push(compatibilityQueue.close());
        compatibilityQueue = null;
      }
      await Promise.all(closers);
    },
  };
}

const defaultQueueClient = createQueueClient();

export function getDefaultQueueClient(): QueueClient {
  return defaultQueueClient;
}

export async function enqueueDiffComparisonJob(data: DiffComparisonJobData): Promise<void> {
  return defaultQueueClient.enqueueDiffComparisonJob(data);
}

export async function enqueueCompatibilityRunJob(data: CompatibilityRunJobData): Promise<void> {
  return defaultQueueClient.enqueueCompatibilityRunJob(data);
}

export async function closeQueues(): Promise<void> {
  return defaultQueueClient.closeQueues();
}
