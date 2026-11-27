import { z } from 'zod';

const email = z.string().trim().toLowerCase().email('A valid email is required').max(160);
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');
const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(80);
const uuid = z.string().uuid('Invalid id');
const role = z.enum(['EDITOR', 'VIEWER'], { message: 'Role must be EDITOR or VIEWER' });

export const schemas = {
  register: z.object({ name, email, password }),
  login: z.object({ email, password: z.string().min(1, 'Password is required').max(128) }),
  updateProfile: z.object({ name }),
  changePassword: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }),

  createWorkspace: z.object({
    name: z.string().trim().min(2, 'Workspace name must be at least 2 characters').max(100),
    description: z.string().trim().max(500).optional().default(''),
  }),
  updateWorkspace: z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      description: z.string().trim().max(500).optional(),
    })
    .refine((v) => v.name !== undefined || v.description !== undefined, 'Nothing to update'),
  addMember: z.object({ email, role: role.default('EDITOR') }),
  updateMember: z.object({ role }),

  createDocument: z.object({
    workspaceId: uuid,
    title: z.string().trim().min(1, 'Title is required').max(200).default('Untitled document'),
  }),
  updateDocument: z.object({ title: z.string().trim().min(1, 'Title is required').max(200) }),

  aiRewrite: z.object({
    documentId: uuid,
    instruction: z.string().trim().min(3, 'Instruction is too short').max(1000),
    sectionIdentifier: z
      .string()
      .trim()
      .max(100)
      .regex(/^(section[\s:#-]*\d+|blocks:\d+-\d+|all|document)$/i, 'Invalid section identifier')
      .optional(),
    autoApply: z.boolean().optional().default(false),
  }),
  aiApply: z.object({ acceptAi: z.array(z.string().max(64)).max(200).optional().default([]) }),

  idParam: z.object({ id: uuid }).passthrough(),
};
