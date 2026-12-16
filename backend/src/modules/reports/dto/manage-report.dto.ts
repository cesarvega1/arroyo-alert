import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

import { ReportSeverity } from '../enums/report-severity.enum.js';
import { ReportVerificationStatus } from '../enums/report-verification-status.enum.js';
import { createReportSchema } from './create-report.dto.js';

export const DEFAULT_REPORT_PAGE = 1;
export const MAX_REPORT_PAGE = 100;
export const DEFAULT_REPORT_PAGE_LIMIT = 20;
export const MAX_REPORT_PAGE_LIMIT = 100;

const unsignedDecimal = z
  .string()
  .regex(/^[0-9]+$/)
  .transform(Number);

export const listReportsSchema = z.strictObject({
  page: unsignedDecimal
    .pipe(z.int().min(1).max(MAX_REPORT_PAGE))
    .default(DEFAULT_REPORT_PAGE),
  limit: unsignedDecimal
    .pipe(z.int().min(1).max(MAX_REPORT_PAGE_LIMIT))
    .default(DEFAULT_REPORT_PAGE_LIMIT),
  categoryId: z.uuid().optional(),
  verificationStatus: z.enum(ReportVerificationStatus).optional(),
  severity: z.enum(ReportSeverity).optional(),
});

export const updateReportSchema = createReportSchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Provide at least one report field',
  })
  .refine(
    ({ latitude, longitude }) =>
      (latitude === undefined) === (longitude === undefined),
    {
      message: 'Latitude and longitude must be supplied together',
      path: ['latitude'],
    },
  );

export type UpdateReportDto = z.infer<typeof updateReportSchema>;

export function parseReportIdentifier(value: unknown): string {
  const result = z.uuid().safeParse(value);
  if (!result.success) {
    throw new BadRequestException('Invalid report or evidence identifier');
  }
  return result.data;
}
