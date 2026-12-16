import { z } from 'zod';

import { latitudeSchema, longitudeSchema } from './create-report.dto.js';

export const DEFAULT_NEARBY_RADIUS_METERS = 1000;
export const MAX_NEARBY_RADIUS_METERS = 10000;
export const DEFAULT_NEARBY_LIMIT = 50;
export const MAX_NEARBY_LIMIT = 100;

const decimalParameter = z
  .string()
  .regex(/^-?(?:\d+|\d*\.\d+)$/)
  .transform(Number);

export const nearbyReportsQuerySchema = z.strictObject({
  latitude: decimalParameter.pipe(latitudeSchema),
  longitude: decimalParameter.pipe(longitudeSchema),
  radiusMeters: decimalParameter
    .pipe(z.number().positive().max(MAX_NEARBY_RADIUS_METERS))
    .default(DEFAULT_NEARBY_RADIUS_METERS),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().min(1).max(MAX_NEARBY_LIMIT))
    .default(DEFAULT_NEARBY_LIMIT),
});

export type NearbyReportsQueryDto = z.infer<typeof nearbyReportsQuerySchema>;
