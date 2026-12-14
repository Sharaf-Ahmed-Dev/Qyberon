import { z } from 'zod';

// Check that :projectId and :apiId are valid UUIDs.
export const changesApiParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

// Check that :projectId, :apiId, and :comparisonId are valid UUIDs.
export const comparisonItemParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
  comparisonId: z.string().uuid('Invalid comparison ID'),
});

// Check the request body to make sure it contains two saved version IDs for comparison.
export const runComparisonBodySchema = z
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

export type ChangesApiParams = z.infer<typeof changesApiParamsSchema>;
export type ComparisonItemParams = z.infer<typeof comparisonItemParamsSchema>;
export type RunComparisonBody = z.infer<typeof runComparisonBodySchema>;
