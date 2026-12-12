import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// Check if the server and database settings have valid values.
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

// load and save the environment settings so they do not need to be checked again.
export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}
