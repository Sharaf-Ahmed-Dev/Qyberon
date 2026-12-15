import { ConnectionOptions } from 'bullmq';

export const QUEUE_NAMES = {
  DIFF_COMPARISONS: 'qyberon-diff-comparisons',
  COMPATIBILITY_RUNS: 'qyberon-compatibility-runs',
} as const;

// Convert a redis:// or rediss:// connection URL into BullMQ ConnectionOptions.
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
