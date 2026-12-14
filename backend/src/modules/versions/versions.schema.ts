import { z } from 'zod';

// Check that projectId and apiId are valid UUIDs.
export const versionsApiParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

// Check that projectId, apiId, and versionId are valid UUIDs.
export const versionItemParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
  versionId: z.string().uuid('Invalid version ID'),
});

// Check that both version IDs are valid and are not the same.
export const compareVersionsQuerySchema = z
  .object({
    baseVersionId: z
      .string({ required_error: 'baseVersionId is required' })
      .uuid('Invalid baseVersionId'),
    targetVersionId: z
      .string({ required_error: 'targetVersionId is required' })
      .uuid('Invalid targetVersionId'),
  })
  .refine((data) => data.baseVersionId !== data.targetVersionId, {
    message: 'baseVersionId and targetVersionId must be different versions',
    path: ['targetVersionId'],
  });

export type VersionsApiParams = z.infer<typeof versionsApiParamsSchema>;
export type VersionItemParams = z.infer<typeof versionItemParamsSchema>;
export type CompareVersionsQuery = z.infer<typeof compareVersionsQuerySchema>;
