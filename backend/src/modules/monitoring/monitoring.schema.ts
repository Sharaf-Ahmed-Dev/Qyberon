import { z } from 'zod';
import { environmentTypeSchema } from '../apis/apis.schema';
import { ALLOWED_HTTP_METHODS } from '../consumers/consumers.schema';

// Check that projectId, apiId, and monitorId are valid UUIDs.
export const monitoringApiParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

export const monitoringTargetParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
  monitorId: z.string().uuid('Invalid monitor ID'),
});

// Check the input fields when creating an API health monitor.
export const createMonitorTargetSchema = z.object({
  name: z
    .string({ required_error: 'Monitor name is required' })
    .trim()
    .min(2, 'Monitor name must be at least 2 characters long')
    .max(100, 'Monitor name must be at most 100 characters long'),
  environment: environmentTypeSchema,
  endpointPath: z
    .string()
    .trim()
    .min(1, 'Endpoint path cannot be empty')
    .max(300, 'Endpoint path must be at most 300 characters long')
    .refine((value) => value.startsWith('/'), 'Endpoint path must start with /')
    .default('/health'),
  httpMethod: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(
      z.enum(ALLOWED_HTTP_METHODS, {
        errorMap: () => ({
          message: 'HTTP method must be GET, POST, PUT, PATCH, DELETE, HEAD, or OPTIONS',
        }),
      })
    )
    .default('GET'),
  expectedStatusCode: z.number().int().min(100).max(599).default(200),
  timeoutMs: z.number().int().min(500).max(30000).default(5000),
  intervalSeconds: z.number().int().min(30).max(86400).default(300),
  isActive: z.boolean().default(true),
});

export type CreateMonitorTargetInput = z.infer<typeof createMonitorTargetSchema>;
