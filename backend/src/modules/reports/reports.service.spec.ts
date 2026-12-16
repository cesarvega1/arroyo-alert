import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthorizationService } from '../auth/services/authorization.service.js';
import { IncidentCategory } from '../incident-categories/entities/incident-category.entity.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { Report } from './entities/report.entity.js';
import { ReportVerificationStatus } from './enums/report-verification-status.enum.js';
import { ReportAccessPolicy } from './report-access.policy.js';
import { ReportsService } from './reports.service.js';

const USER = { id: '550e8400-e29b-41d4-a716-446655440001', roleId: 'role-id' };
const REPORT = {
  categoryId: '550e8400-e29b-41d4-a716-446655440002',
  description: 'Water covering the street.',
  latitude: 10.9685,
  longitude: -74.7813,
};
const SEARCH = { latitude: '10.9685', longitude: '-74.7813' };
const STORED = {
  id: 'report-id',
  ...REPORT,
  userId: USER.id,
  verificationStatus: ReportVerificationStatus.PENDING,
  severity: null,
  createdAt: new Date('2026-12-16T12:00:00Z'),
  updatedAt: new Date('2026-12-16T12:00:00Z'),
};

describe('ReportsService', () => {
  const findOne = vi.fn();
  const save = vi.fn();
  const transaction = vi.fn();
  const query = vi.fn();
  const getAuthorizationContext = vi.fn();
  const service = new ReportsService(
    { transaction, query } as unknown as DataSource,
    new ReportAccessPolicy({
      getAuthorizationContext,
    } as unknown as AuthorizationService),
  );

  beforeEach(() => {
    vi.resetAllMocks();
    transaction.mockImplementation(
      async (
        _isolation: string,
        work: (manager: {
          findOne: typeof findOne;
          save: typeof save;
        }) => Promise<unknown>,
      ) => work({ findOne, save }),
    );
    findOne.mockResolvedValue({ id: REPORT.categoryId });
    save.mockResolvedValue(STORED);
    getAuthorizationContext.mockResolvedValue({
      permissions: [PermissionName.REPORTS_READ_OWN],
    });
    query.mockResolvedValue([{ ...STORED, distanceMeters: 12 }]);
  });

  it('locks the active category and persists server-controlled ownership and status', async () => {
    const result = await service.create(USER.id, {
      ...REPORT,
      description: ` ${REPORT.description} `,
    });

    expect(transaction).toHaveBeenCalledWith(
      'READ COMMITTED',
      expect.any(Function),
    );
    expect(findOne).toHaveBeenCalledWith(IncidentCategory, {
      select: { id: true },
      where: { id: REPORT.categoryId, isActive: true },
      lock: { mode: 'pessimistic_read' },
    });
    expect(save).toHaveBeenCalledWith(Report, {
      userId: USER.id,
      categoryId: REPORT.categoryId,
      description: REPORT.description,
      location: {
        type: 'Point',
        coordinates: [REPORT.longitude, REPORT.latitude],
      },
      verificationStatus: 'PENDING',
      severity: null,
    });
    expect(result).toEqual({
      ...REPORT,
      id: STORED.id,
      verificationStatus: 'PENDING',
      severity: null,
      createdAt: STORED.createdAt.toISOString(),
      updatedAt: STORED.updatedAt.toISOString(),
    });
  });

  it('rejects invalid data before starting a transaction', async () => {
    await expect(
      service.create(USER.id, { ...REPORT, userId: 'another-user' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing active category and skips saving', async () => {
    findOne.mockResolvedValue(null);
    await expect(service.create(USER.id, REPORT)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('uses a generic error when report creation fails in the database', async () => {
    save.mockRejectedValue(new Error('Private database exception'));
    await expect(service.create(USER.id, REPORT)).rejects.toMatchObject({
      name: InternalServerErrorException.name,
      message: 'Report creation is currently unavailable',
    });
  });

  it.each(
    [
      [PermissionName.REPORTS_READ_OWN],
      [PermissionName.REPORTS_READ],
      [PermissionName.REPORTS_READ, PermissionName.REPORTS_READ_OWN],
    ].map((permissions) => ({ permissions })),
  )(
    'binds a caller filter for $permissions before applying the limit',
    async ({ permissions }) => {
      getAuthorizationContext.mockResolvedValue({ permissions });

      const result = await service.findNearby(USER, SEARCH);

      expect(query).toHaveBeenCalledWith(
        expect.stringMatching(
          /report\.user_id = \$5::uuid\s+ORDER BY "distanceMeters", report\.id\s+LIMIT \$4/,
        ),
        [REPORT.longitude, REPORT.latitude, 1000, 50, USER.id],
      );
      expect(query.mock.calls[0]?.[0]).not.toContain(USER.id);
      expect(result[0]).toMatchObject({ id: STORED.id, distanceMeters: 12 });
      expect(result[0]).not.toHaveProperty('userId');
    },
  );

  it('binds longitude, latitude, radius and limit for an authorized moderation search', async () => {
    getAuthorizationContext.mockResolvedValue({
      permissions: [
        PermissionName.REPORTS_READ,
        PermissionName.REPORTS_MODERATE,
      ],
    });

    await service.findNearby(USER, {
      ...SEARCH,
      radiusMeters: '10000',
      limit: '100',
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(
        'ST_DWithin(report.location, origin.location, $3::double precision)',
      ),
      [REPORT.longitude, REPORT.latitude, 10000, 100],
    );
    expect(query.mock.calls[0]?.[0]).not.toContain('report.user_id');
  });

  it('rejects callers without read permissions before query validation or execution', async () => {
    getAuthorizationContext.mockResolvedValue({
      permissions: [PermissionName.REPORTS_MODERATE],
    });
    await expect(service.findNearby(USER, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects invalid spatial input before querying the database', async () => {
    await expect(
      service.findNearby(USER, { ...SEARCH, limit: '1; SELECT 1' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('uses a generic error when a nearby search fails in the database', async () => {
    query.mockRejectedValue(new Error('Private database exception'));
    await expect(service.findNearby(USER, SEARCH)).rejects.toMatchObject({
      name: InternalServerErrorException.name,
      message: 'Nearby reports are currently unavailable',
    });
  });
});
