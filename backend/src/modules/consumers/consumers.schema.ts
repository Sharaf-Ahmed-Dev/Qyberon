import { z } from 'zod';

export const ALLOWED_HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const;

export type ConsumerHttpMethod = (typeof ALLOWED_HTTP_METHODS)[number];

// Checks that projectId, consumerId, and dependencyId in the URL are valid UUIDs.
export const projectConsumersParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
});

export const consumerItemParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  consumerId: z.string().uuid('Invalid consumer ID'),
});

export const consumerDependencyParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  consumerId: z.string().uuid('Invalid consumer ID'),
  dependencyId: z.string().uuid('Invalid dependency ID'),
});

// Checks the details when adding a consumer service to a project.
export const createConsumerSchema = z.object({
  name: z
    .string({ required_error: 'Consumer name is required' })
    .trim()
    .min(2, 'Consumer name must be at least 2 characters long')
    .max(100, 'Consumer name must be at most 100 characters long'),
  ownerTeam: z
    .string({ required_error: 'Owner team is required' })
    .trim()
    .min(2, 'Owner team must be at least 2 characters long')
    .max(100, 'Owner team must be at most 100 characters long'),
  contactEmail: z
    .string({ required_error: 'Contact email is required' })
    .trim()
    .email('Invalid contact email address')
    .transform((value) => value.toLowerCase()),
  description: z
    .string()
    .trim()
    .max(500, 'Description must be at most 500 characters long')
    .optional(),
});

// Checks the details when linking a consumer to an API endpoint.
export const addEndpointDependencySchema = z.object({
  apiServiceId: z
    .string({ required_error: 'apiServiceId is required' })
    .uuid('Invalid API service ID'),
  httpMethod: z
    .string({ required_error: 'HTTP method is required' })
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(
      z.enum(ALLOWED_HTTP_METHODS, {
        errorMap: () => ({
          message: 'HTTP method must be GET, POST, PUT, PATCH, DELETE, HEAD, or OPTIONS',
        }),
      })
    ),
  endpointPath: z
    .string({ required_error: 'Endpoint path is required' })
    .trim()
    .min(1, 'Endpoint path is required')
    .max(300, 'Endpoint path must be at most 300 characters long')
    .refine((value) => value.startsWith('/'), 'Endpoint path must start with /')
    .transform((value) => value.replace(/\/+$/, '') || '/'),
  notes: z
    .string()
    .trim()
    .max(500, 'Notes must be at most 500 characters long')
    .optional(),
});

export type CreateConsumerInput = z.infer<typeof createConsumerSchema>;
export type AddEndpointDependencyInput = z.infer<typeof addEndpointDependencySchema>;
