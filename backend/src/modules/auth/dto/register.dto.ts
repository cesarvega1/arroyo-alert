import { z } from 'zod';

import { normalizeEmail } from '../../users/utils/normalize-email.util.js';

export const registerSchema = z.strictObject({
  fullName: z.string().trim().min(2).max(150),

  email: z.string().transform(normalizeEmail).pipe(z.email().max(254)),

  password: z.string().min(15).max(128),
});

export type RegisterDto = z.infer<typeof registerSchema>;
