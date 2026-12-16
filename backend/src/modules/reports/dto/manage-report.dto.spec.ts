import { describe, expect, it } from 'vitest';

import { listReportsSchema, updateReportSchema } from './manage-report.dto.js';

describe('Report management validation', () => {
  it('defaults pagination and accepts bounded integer strings and combined filters', () => {
    expect(listReportsSchema.parse({})).toEqual({ page: 1, limit: 20 });
    const values = {
      page: '100',
      limit: '100',
      categoryId: '550e8400-e29b-41d4-a716-446655440001',
      verificationStatus: 'VERIFIED',
      severity: 'HIGH',
    };
    expect(listReportsSchema.parse(values)).toEqual({
      ...values,
      page: 100,
      limit: 100,
    });
  });

  it.each([
    { page: '101' },
    { page: '0' },
    { page: '1e1' },
    { page: ' 1' },
    { limit: '101' },
    { limit: '1.1' },
    { limit: '' },
    { limit: '0x10' },
    { limit: 10 },
    { limit: ['10', '20'] },
    { userId: 'other' },
    { categoryId: 'invalid' },
    { severity: 'low' },
    { verificationStatus: 'COMPLETE' },
  ])('rejects invalid list query %j', (query) => {
    expect(listReportsSchema.safeParse(query).success).toBe(false);
  });

  it('uses trimmed description and validates paired coordinates', () => {
    expect(
      updateReportSchema.parse({
        description: ' Water covering the street. ',
        latitude: -90,
        longitude: 180,
      }),
    ).toEqual({
      description: 'Water covering the street.',
      latitude: -90,
      longitude: 180,
    });
  });

  it.each([
    {},
    { description: ' ' },
    { latitude: 1 },
    { longitude: 1 },
    { latitude: '1', longitude: 2 },
    { latitude: 91, longitude: 1 },
    { categoryId: 'invalid' },
    { verificationStatus: 'VERIFIED' },
    { severity: 'LOW' },
    { userId: 'other' },
    { createdAt: 'yesterday' },
    { incidentId: 'incident' },
  ])('rejects invalid or server-controlled patch %j', (patch) => {
    expect(updateReportSchema.safeParse(patch).success).toBe(false);
  });
});
