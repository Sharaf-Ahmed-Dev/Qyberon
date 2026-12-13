import { z } from 'zod';

export const ENVIRONMENT_TYPES = ['DEV', 'STAGING', 'PROD'] as const;
export type EnvironmentName = (typeof ENVIRONMENT_TYPES)[number];

export const environmentTypeSchema = z.enum(ENVIRONMENT_TYPES, {
  errorMap: () => ({ message: 'Environment must be DEV, STAGING, or PROD' }),
});

// Check that the URL uses http:// or https:// and is valid.
const httpUrlSchema = z
  .string({ required_error: 'Base URL is required' })
  .trim()
  .url('Base URL must be a valid URL')
  .max(500, 'Base URL must be at most 500 characters long')
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Base URL must start with http:// or https://');

// Check that the project ID and API ID in the URL are valid.
export const projectApisParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
});

export const apiItemParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

export const apiEnvironmentParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
  environment: environmentTypeSchema,
});

// Check the data when creating a new API.
export const createApiSchema = z.object({
  name: z
    .string({ required_error: 'API name is required' })
    .trim()
    .min(2, 'API name must be at least 2 characters long')
    .max(100, 'API name must be at most 100 characters long'),
  basePath: z
    .string({ required_error: 'Base path is required' })
    .trim()
    .min(1, 'Base path is required')
    .max(200, 'Base path must be at most 200 characters long')
    .refine((value) => value.startsWith('/'), 'Base path must start with /'),
  description: z
    .string()
    .trim()
    .max(500, 'Description must be at most 500 characters long')
    .optional(),
});

// Check the data when updating an existing API. At least one field must be provided.
export const updateApiSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'API name must be at least 2 characters long')
      .max(100, 'API name must be at most 100 characters long')
      .optional(),
    basePath: z
      .string()
      .trim()
      .min(1, 'Base path cannot be empty')
      .max(200, 'Base path must be at most 200 characters long')
      .refine((value) => value.startsWith('/'), 'Base path must start with /')
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be at most 500 characters long')
      .nullable()
      .optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined || data.basePath !== undefined || data.description !== undefined,
    {
      message: 'At least one field (name, basePath, or description) must be provided',
    }
  );

// Check the data when adding or updating an API environment URL.
export const upsertApiEnvironmentBodySchema = z.object({
  environment: environmentTypeSchema.optional(),
  baseUrl: httpUrlSchema,
});

export type CreateApiInput = z.infer<typeof createApiSchema>;
export type UpdateApiInput = z.infer<typeof updateApiSchema>;
export type UpsertApiEnvironmentBody = z.infer<typeof upsertApiEnvironmentBodySchema>;
