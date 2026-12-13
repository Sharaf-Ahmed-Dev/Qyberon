import { z } from 'zod';

// Check that the project ID is a valid UUID.
export const projectParamsSchema = z.object({
  projectId: z.string().uuid('Invalid project ID'),
});

// Check the project details before creating a new project.
export const createProjectSchema = z.object({
  name: z
    .string({ required_error: 'Project name is required' })
    .trim()
    .min(2, 'Project name must be at least 2 characters long')
    .max(100, 'Project name must be at most 100 characters long'),
  description: z
    .string()
    .trim()
    .max(500, 'Description must be at most 500 characters long')
    .optional(),
});

// Check the project details before updating and make sure at least one field is provided.
export const updateProjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Project name must be at least 2 characters long')
      .max(100, 'Project name must be at most 100 characters long')
      .optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must be at most 500 characters long')
      .nullable()
      .optional(),
  })
  .refine((data) => data.name !== undefined || data.description !== undefined, {
    message: 'At least one field (name or description) must be provided',
  });

export type ProjectParams = z.infer<typeof projectParamsSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
