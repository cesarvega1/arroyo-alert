import { z } from 'zod';

export const MIN_REPORT_DESCRIPTION_LENGTH = 10;
export const MAX_REPORT_DESCRIPTION_LENGTH = 1000;
export const MAX_LATITUDE = 90;
export const MAX_LONGITUDE = 180;

export const latitudeSchema = z.number().min(-MAX_LATITUDE).max(MAX_LATITUDE);
export const longitudeSchema = z
  .number()
  .min(-MAX_LONGITUDE)
  .max(MAX_LONGITUDE);

export const createReportSchema = z.strictObject({
  categoryId: z.uuid(),
  description: z
    .string()
    .trim()
    .min(MIN_REPORT_DESCRIPTION_LENGTH)
    .max(MAX_REPORT_DESCRIPTION_LENGTH),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

export type CreateReportDto = z.infer<typeof createReportSchema>;
