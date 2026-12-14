import { z } from 'zod';

export const SPEC_FORMATS = ['YAML', 'JSON'] as const;

// Check that projectId and apiId are valid UUIDs.
export const specificationParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
  apiId: z.string().uuid('Invalid API ID'),
});

// Check the uploaded OpenAPI specification data before processing its content.
export const uploadSpecificationSchema = z.object({
  versionTag: z
    .string({ required_error: 'Version tag is required' })
    .trim()
    .min(1, 'Version tag is required')
    .max(50, 'Version tag must be at most 50 characters long')
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      'Version tag may only contain letters, numbers, dots, underscores, and hyphens'
    ),
  specFormat: z.enum(SPEC_FORMATS, {
    errorMap: () => ({ message: 'Spec format must be YAML or JSON' }),
  }),
  rawSpecContent: z
    .string({ required_error: 'Specification content is required' })
    .refine((value) => value.trim().length > 0, 'Specification content cannot be empty'),
});

export type SpecificationParams = z.infer<typeof specificationParamsSchema>;
export type UploadSpecificationInput = z.infer<typeof uploadSpecificationSchema>;
