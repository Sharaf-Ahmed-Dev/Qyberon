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

// Check if the optional ?async=true|false query parameter is used to run the comparison in the background.
export const runComparisonQuerySchema = z.object({
  async: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

// Check the POST request body to make sure it contains two saved versions to compare
export const runComparisonBodySchema = z
  .object({
    baseVersionId: z
      .string({ required_error: 'baseVersionId is required' })
      .uuid('Invalid baseVersionId'),
    targetVersionId: z
      .string({ required_error: 'targetVersionId is required' })
      .uuid('Invalid targetVersionId'),
    async: z.boolean().optional(),
  })
  .refine((data) => data.baseVersionId !== data.targetVersionId, {
    message: 'baseVersionId and targetVersionId must be different versions',
    path: ['targetVersionId'],
  });

export type ChangesApiParams = z.infer<typeof changesApiParamsSchema>;
export type ComparisonItemParams = z.infer<typeof comparisonItemParamsSchema>;
export type RunComparisonQuery = z.infer<typeof runComparisonQuerySchema>;
export type RunComparisonBody = z.infer<typeof runComparisonBodySchema>;
