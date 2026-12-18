import { z } from 'zod';

import {
  latitudeSchema,
  longitudeSchema,
} from '../../../common/validation/coordinates.schema.js';
import { IncidentSeverity } from '../enums/incident-severity.enum.js';

export const incidentIdSchema = z.uuid().toLowerCase();

export const createIncidentSchema = z.strictObject({
  categoryId: z.uuid().toLowerCase(),
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(1000),
  severity: z.enum(IncidentSeverity),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

export const updateIncidentSchema = createIncidentSchema
  .partial()
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Provide at least one field',
  )
  .refine(
    ({ latitude, longitude }) =>
      (latitude === undefined) === (longitude === undefined),
    'Provide both coordinates',
  );
