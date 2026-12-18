import { z } from 'zod';

import {
  latitudeSchema,
  longitudeSchema,
} from '../../../common/validation/coordinates.schema.js';
export {
  MAX_LATITUDE,
  MAX_LONGITUDE,
  latitudeSchema,
  longitudeSchema,
} from '../../../common/validation/coordinates.schema.js';

export const MIN_REPORT_DESCRIPTION_LENGTH = 10;
export const MAX_REPORT_DESCRIPTION_LENGTH = 1000;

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
