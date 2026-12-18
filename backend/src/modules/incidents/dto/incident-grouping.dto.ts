import { z } from 'zod';

import {
  latitudeSchema,
  longitudeSchema,
} from '../../../common/validation/coordinates.schema.js';
import type { Incident } from '../entities/incident.entity.js';
import { incidentIdSchema } from './incident-input.dto.js';

export const DEFAULT_RADIUS_METERS = 500;
export const MAX_RADIUS_METERS = 2000;
export const DEFAULT_RESULT_LIMIT = 20;
export const MAX_RESULT_LIMIT = 100;
export const MAX_ASSOCIATION_METERS = 2000;

export const reportIdSchema = z.uuid().toLowerCase();
export const searchOptionsSchema = z.strictObject({
  radiusMeters: z
    .number()
    .positive()
    .max(MAX_RADIUS_METERS)
    .default(DEFAULT_RADIUS_METERS),
  limit: z.int().min(1).max(MAX_RESULT_LIMIT).default(DEFAULT_RESULT_LIMIT),
});

export const duplicateSearchSchema = searchOptionsSchema.extend({
  categoryId: z.uuid().toLowerCase(),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  excludeIncidentId: incidentIdSchema.optional(),
});

export const associationSchema = z.strictObject({
  reportId: reportIdSchema,
  incidentId: incidentIdSchema,
  confirmed: z.literal(true),
});

export type IncidentSearch = z.infer<typeof duplicateSearchSchema>;
export type IncidentCandidate = Pick<
  Incident,
  'id' | 'categoryId' | 'title' | 'status' | 'severity'
> & {
  latitude: number;
  longitude: number;
  distanceMeters: number;
};
