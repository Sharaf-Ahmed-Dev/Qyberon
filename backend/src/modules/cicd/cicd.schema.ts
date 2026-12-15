import { z } from 'zod';
import { SPEC_FORMATS } from '../specifications/specifications.schema';

// Check that projectId, keyId, and apiId are valid UUIDs.
export const cicdProjectParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
});

export const cicdKeyParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  keyId: z.string().uuid('Invalid API key ID'),
});

export const cicdApiRunsParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

// Check the fields when creating a CI/CD API key for a project.
export const createApiKeySchema = z.object({
  name: z
    .string({ required_error: 'API key name is required' })
    .trim()
    .min(2, 'API key name must be at least 2 characters long')
    .max(100, 'API key name must be at most 100 characters long'),
  expiresInDays: z
    .number()
    .int()
    .min(1, 'expiresInDays must be at least 1 day')
    .max(365, 'expiresInDays must be at most 365 days')
    .optional(),
});

// Optional Git details sent by GitHub Actions pull request workflows.
export const ciGitContextSchema = z.object({
  repository: z.string().trim().max(200).optional(),
  branch: z.string().trim().max(200).optional(),
  commitSha: z.string().trim().max(100).optional(),
  pullRequestNumber: z.number().int().positive().optional(),
});

// Check the request data for POST /api/v1/cicd/check.
export const ciCheckBodySchema = z.object({
  apiServiceId: z
    .string({ required_error: 'apiServiceId is required' })
    .uuid('Invalid API service ID'),
  specFormat: z.enum(SPEC_FORMATS, {
    errorMap: () => ({ message: 'Spec format must be YAML or JSON' }),
  }),
  rawSpecContent: z
    .string({ required_error: 'Specification content is required' })
    .refine((value) => value.trim().length > 0, 'Specification content cannot be empty'),
  baseVersionTag: z.string().trim().min(1).max(50).optional(),
  failOnBreaking: z.boolean().default(true),
  failOnWarning: z.boolean().default(false),
  runCompatibilitySuites: z.boolean().default(true),
  gitContext: ciGitContextSchema.optional(),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
export type CiCheckInput = z.infer<typeof ciCheckBodySchema>;
