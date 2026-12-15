import { getWorkerEnv } from './config/env';
import { disconnectPrisma, getPrismaClient } from './db/prisma';
import { parseRedisConnectionOptions } from './lib/redis';
import { createCompatibilityWorker } from './processors/compatibility.processor';
import { createDiffWorker } from './processors/diff.processor';

const env = getWorkerEnv();

// Touch Prisma once on boot so configuration issues surface immediately.
getPrismaClient();

const redisConnection = parseRedisConnectionOptions(env.REDIS_URL);
const diffWorker = createDiffWorker(redisConnection, env.WORKER_CONCURRENCY);
const compatibilityWorker = createCompatibilityWorker(redisConnection, env.WORKER_CONCURRENCY);

diffWorker.on('failed', (job, err) => {
  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Diff worker job error',
      jobId: job?.id,
      error: err.message,
      timestamp: new Date().toISOString(),
    })
  );
});

compatibilityWorker.on('failed', (job, err) => {
  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Compatibility worker job error',
      jobId: job?.id,
      error: err.message,
      timestamp: new Date().toISOString(),
    })
  );
});

console.info(
  JSON.stringify({
    level: 'info',
    message: 'QYBERON background workers started',
    environment: env.NODE_ENV,
    concurrency: env.WORKER_CONCURRENCY,
    timestamp: new Date().toISOString(),
  })
);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  console.info(
    JSON.stringify({
      level: 'info',
      message: `Received ${signal}, shutting down background workers gracefully`,
      timestamp: new Date().toISOString(),
    })
  );

  try {
    await Promise.all([diffWorker.close(), compatibilityWorker.close()]);
    await disconnectPrisma();
    process.exit(0);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown worker shutdown error';
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'Error shutting down workers',
        error: message,
        timestamp: new Date().toISOString(),
      })
    );
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
