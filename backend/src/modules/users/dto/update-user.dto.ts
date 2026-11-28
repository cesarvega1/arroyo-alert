import { z } from 'zod';

import { normalizeEmail } from '../utils/normalize-email.util.js';

export const updateUserSchema = z
  .strictObject({
    fullName: z.string().trim().min(2).max(150).optional(),

    email: z
      .string()
      .transform(normalizeEmail)
      .pipe(z.email().max(254))
      .optional(),
  })
  .refine((data) => data.fullName !== undefined || data.email !== undefined, {
    message: 'At least one field must be provided.',
  });

export type UpdateUserDto = z.infer<typeof updateUserSchema>;
