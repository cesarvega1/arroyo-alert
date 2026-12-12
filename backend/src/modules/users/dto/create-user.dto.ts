import { z } from 'zod';

import { normalizeEmail } from '../utils/normalize-email.util.js';

export const createUserSchema = z.strictObject({
  fullName: z.string().trim().min(2).max(150),

  email: z.string().transform(normalizeEmail).pipe(z.email().max(254)),

  passwordHash: z.string().min(1).max(255),

  roleId: z.uuid(),
});

export type CreateUserDto = z.infer<typeof createUserSchema>;
