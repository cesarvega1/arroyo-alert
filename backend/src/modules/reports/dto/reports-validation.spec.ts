import { describe, expect, it } from 'vitest';

import {
  createReportSchema,
  MAX_REPORT_DESCRIPTION_LENGTH,
} from './create-report.dto.js';
import { nearbyReportsQuerySchema } from './nearby-reports-query.dto.js';

const VALID_REPORT = {
  categoryId: '550e8400-e29b-41d4-a716-446655440000',
  description: 'Water covering the street.',
  latitude: 10.9685,
  longitude: -74.7813,
};
const VALID_QUERY = { latitude: '10.9685', longitude: '-74.7813' };

describe('Report data validation', () => {
  it('trims the description and accepts the coordinate and description boundaries', () => {
    const description = 'a'.repeat(MAX_REPORT_DESCRIPTION_LENGTH);
    expect(
      createReportSchema.parse({
        ...VALID_REPORT,
        description: ` ${description} `,
        latitude: -90,
        longitude: 180,
      }),
    ).toMatchObject({ description, latitude: -90, longitude: 180 });
    expect(
      createReportSchema.safeParse({
        ...VALID_REPORT,
        description: '0123456789',
        latitude: 90,
        longitude: -180,
      }).success,
    ).toBe(true);
  });

  it.each([
    { categoryId: 'invalid' },
    { description: '   ' },
    { description: 'too short' },
    { description: 12345 },
    { description: 'a'.repeat(MAX_REPORT_DESCRIPTION_LENGTH + 1) },
    { latitude: '10.9685' },
    { longitude: null },
    { latitude: NaN },
    { longitude: Infinity },
    { latitude: 90.01 },
    { longitude: -180.01 },
  ])('rejects invalid report data %j', (invalid) => {
    expect(
      createReportSchema.safeParse({ ...VALID_REPORT, ...invalid }).success,
    ).toBe(false);
  });

  it.each([
    'id',
    'userId',
    'verificationStatus',
    'severity',
    'incidentId',
    'createdAt',
    'updatedAt',
    'evidences',
    'arbitrary',
  ])('rejects client property %s', (property) => {
    expect(
      createReportSchema.safeParse({ ...VALID_REPORT, [property]: null })
        .success,
    ).toBe(false);
  });
});

describe('Nearby query validation', () => {
  it('parses decimal coordinate strings and supplies the bounded defaults', () => {
    expect(nearbyReportsQuerySchema.parse(VALID_QUERY)).toEqual({
      latitude: 10.9685,
      longitude: -74.7813,
      radiusMeters: 1000,
      limit: 50,
    });
  });

  it('accepts the maximum radius and limit', () => {
    expect(
      nearbyReportsQuerySchema.parse({
        ...VALID_QUERY,
        latitude: '90',
        longitude: '-180',
        radiusMeters: '10000',
        limit: '100',
      }),
    ).toEqual({
      latitude: 90,
      longitude: -180,
      radiusMeters: 10000,
      limit: 100,
    });
  });

  it.each([
    { latitude: '' },
    { latitude: ' ' },
    { longitude: ' 2' },
    { latitude: '1\n' },
    { longitude: '0 OR 1=1' },
    { latitude: '1e1' },
    { longitude: '0x10' },
    { longitude: ['1', '2'] },
    { latitude: 10 },
    { latitude: 'NaN' },
    { longitude: 'Infinity' },
    { latitude: '-90.01' },
    { longitude: '180.01' },
    { radiusMeters: '-1' },
    { radiusMeters: '0' },
    { radiusMeters: '10000.01' },
    { radiusMeters: '' },
    { limit: '0' },
    { limit: '1.5' },
    { limit: '101' },
    { limit: '' },
    { userId: 'injected' },
    { longitude: undefined },
  ])('rejects invalid query input %j', (invalid) => {
    expect(
      nearbyReportsQuerySchema.safeParse({ ...VALID_QUERY, ...invalid })
        .success,
    ).toBe(false);
  });
});
