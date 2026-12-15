import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// Validate worker runtime environment variables before connecting to Postgres or Redis.
const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL is required' })
    .trim()
    .min(1, 'DATABASE_URL cannot be empty')
    .refine(
      (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'DATABASE_URL must be a PostgreSQL connection string (postgresql:// or postgres://)'
    ),
  REDIS_URL: z
    .string({ required_error: 'REDIS_URL is required' })
    .trim()
    .refine(
      (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
      'REDIS_URL must start with redis:// or rediss://'
    ),
  OASDIFF_PATH: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.string().trim().min(1).default('oasdiff')
  ),
  OASDIFF_TIMEOUT_MS: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1000).max(120000).default(15000)
  ),
  WORKER_CONCURRENCY: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1).max(50).default(5)
  ),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

let cachedEnv: WorkerEnv | null = null;

export function getWorkerEnv(): WorkerEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = workerEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid worker environment configuration: ${details}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}
