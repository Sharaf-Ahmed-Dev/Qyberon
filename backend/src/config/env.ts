import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

function parseBooleanEnv(value: unknown): unknown {
  if (value === undefined || value === '') {
    return false;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return value;
}

// Check if the server, database, JWT, oasdiff, and Redis settings have valid values.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1).max(65535).default(4000)
  ),
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL is required' })
    .trim()
    .min(1, 'DATABASE_URL cannot be empty')
    .refine(
      (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'DATABASE_URL must be a PostgreSQL connection string (postgresql:// or postgres://)'
    ),
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is required' })
    .trim()
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.string().trim().min(1).default('7d')
  ),
  OASDIFF_PATH: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.string().trim().min(1).default('oasdiff')
  ),
  OASDIFF_TIMEOUT_MS: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1000).max(120000).default(15000)
  ),
  REDIS_URL: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z
      .string()
      .trim()
      .refine(
        (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
        'REDIS_URL must start with redis:// or rediss://'
      )
      .optional()
  ),
  ENABLE_BACKGROUND_WORKERS: z.preprocess(parseBooleanEnv, z.boolean()),
});

export type Env = z.infer<typeof envSchema>;

// Check the environment settings and show an error if any value is invalid.
export function parseEnv(rawEnv: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const formattedErrors = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formattedErrors}`);
  }

  return result.data;
}

let cachedEnv: Env | null = null;

// Load and cache validated settings so repeated lookups do not re-parse process.env.
export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

// Clear the cached settings (used in unit tests that swap process.env values).
export function resetEnvCache(): void {
  cachedEnv = null;
}
