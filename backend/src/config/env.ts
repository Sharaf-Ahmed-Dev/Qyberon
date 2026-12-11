import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// Rules for validating our server settings before the app starts
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.preprocess(
    (value: unknown) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(1).max(65535).default(4000)
  ),
});

export type Env = z.infer<typeof envSchema>;

// Check the environment variables and stop immediately if something is wrong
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

export const env: Env = parseEnv(process.env);
