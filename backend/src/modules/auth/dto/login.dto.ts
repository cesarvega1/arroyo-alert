import { z } from 'zod';

import { normalizeEmail } from '../../users/utils/normalize-email.util.js';

export const loginSchema = z.strictObject({
  email: z.string().transform(normalizeEmail).pipe(z.email().max(254)),

  password: z.string().min(1).max(128),
});

export type loginDto = z.infer<typeof loginSchema>;
