import { z } from 'zod';
import { ALLOWED_HTTP_METHODS } from '../consumers/consumers.schema';

// Check that the URL parameters are valid UUIDs.
export const compatibilityApiParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

export const compatibilitySuiteParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
  suiteId: z.string().uuid('Invalid suite ID'),
});

export const compatibilityRunParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
  suiteId: z.string().uuid('Invalid suite ID'),
  runId: z.string().uuid('Invalid run ID'),
});

// Check the required endpoint details, such as HTTP method, path, and expected status codes.
export const requiredEndpointRuleSchema = z.object({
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
  expectedStatusCodes: z
    .array(z.number().int().min(100).max(599))
    .min(1, 'At least one expected status code is required when specified')
    .optional(),
});

// Set the rules and endpoint requirements for a compatibility suite.
export const compatibilityRulesSchema = z.object({
  failOnBreaking: z.boolean().default(true),
  failOnWarning: z.boolean().default(false),
  requiredEndpoints: z.array(requiredEndpointRuleSchema).max(100).default([]),
});

// Check the request data when creating a compatibility suite.
export const createCompatibilitySuiteSchema = z.object({
  name: z
    .string({ required_error: 'Suite name is required' })
    .trim()
    .min(2, 'Suite name must be at least 2 characters long')
    .max(100, 'Suite name must be at most 100 characters long'),
  description: z
    .string()
    .trim()
    .max(500, 'Description must be at most 500 characters long')
    .optional(),
  consumerServiceId: z.string().uuid('Invalid consumer service ID').optional(),
  rules: compatibilityRulesSchema.default({
    failOnBreaking: true,
    failOnWarning: false,
    requiredEndpoints: [],
  }),
});

// Check the optional ?async=true|false query flag for background job execution.
export const runCompatibilityQuerySchema = z.object({
  async: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

// Check the request data when starting a compatibility run.
export const runCompatibilitySchema = z.object({
  apiVersionId: z
    .string({ required_error: 'apiVersionId is required' })
    .uuid('Invalid API version ID'),
  comparisonId: z.string().uuid('Invalid comparison ID').optional(),
  async: z.boolean().optional(),
});

export type RequiredEndpointRule = z.infer<typeof requiredEndpointRuleSchema>;
export type CompatibilityRules = z.infer<typeof compatibilityRulesSchema>;
export type CreateCompatibilitySuiteInput = z.infer<typeof createCompatibilitySuiteSchema>;
export type RunCompatibilityQuery = z.infer<typeof runCompatibilityQuerySchema>;
export type RunCompatibilityInput = z.infer<typeof runCompatibilitySchema>;
