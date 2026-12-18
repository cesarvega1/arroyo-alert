import { z } from 'zod';

export const MAX_LATITUDE = 90;
export const MAX_LONGITUDE = 180;

export const latitudeSchema = z.number().min(-MAX_LATITUDE).max(MAX_LATITUDE);
export const longitudeSchema = z
  .number()
  .min(-MAX_LONGITUDE)
  .max(MAX_LONGITUDE);
