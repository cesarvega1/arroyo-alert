import { isAbsolute, parse, resolve } from 'node:path';
import { z } from 'zod';

export const envSchema = z
  .object({
    // Application configuration
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),

    PORT: z.coerce.number().int().min(1).max(65535).default(3000),

    API_PREFIX: z.string().trim().min(1).default('api/v1'),

    // Database configuration
    DB_HOST: z.string().trim().min(1),

    DB_PORT: z.coerce.number().int().min(1).max(65535),

    DB_USER: z.string().trim().min(1),

    DB_PASSWORD: z.string().min(1),

    DB_NAME: z.string().trim().min(1),

    REPORT_EVIDENCE_STORAGE_ROOT: z
      .string()
      .trim()
      .refine(
        (value) => {
          const directory = resolve(value);
          return (
            isAbsolute(value) &&
            directory !== parse(directory).root &&
            !value.includes('\0')
          );
        },
        { message: 'Evidence storage must be an absolute, non-root directory' },
      )
      .optional(),

    // JWT configuration
    JWT_ACCESS_SECRET: z.string().regex(/^[a-fA-F0-9]{128}$/, {
      message: 'JWT secret must contain 128 hexadecimal characters',
    }),

    JWT_ACCESS_EXPIRES_IN: z.coerce
      .number()
      .int()
      .min(60)
      .max(900)
      .default(900),

    JWT_ISSUER: z.string().trim().min(1),

    JWT_AUDIENCE: z.string().trim().min(1),

    // Refresh token configuration
    REFRESH_TOKEN_EXPIRES_IN: z.coerce
      .number()
      .int()
      .min(86_400)
      .max(604_800)
      .default(604_800),
  })

  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'test') {
      if (env.DB_HOST !== '127.0.0.1') {
        ctx.addIssue({
          code: 'custom',
          path: ['DB_HOST'],
          message: 'Testing must use the local database host',
        });
      }

      if (env.DB_PORT !== 5435) {
        ctx.addIssue({
          code: 'custom',
          path: ['DB_PORT'],
          message: 'Testing must use database port 5435',
        });
      }

      if (env.DB_NAME !== 'arroyo_alert_test') {
        ctx.addIssue({
          code: 'custom',
          path: ['DB_NAME'],
          message: 'Testing must use arroyo_alert_test',
        });
      }

      if (env.DB_USER !== 'arroyo_test') {
        ctx.addIssue({
          code: 'custom',
          path: ['DB_USER'],
          message: 'Testing must use arroyo_test',
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;
