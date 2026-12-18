import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationService } from '../auth/services/authorization.service.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { Report } from '../reports/entities/report.entity.js';
import { Incident } from './entities/incident.entity.js';
import { IncidentGroupingService } from './incident-grouping.service.js';

const caller = {
  id: randomUUID(),
  roleId: randomUUID(),
  permissions: Object.values(PermissionName),
};
const reportId = randomUUID();
const incidentId = randomUUID();
const categoryId = randomUUID();
const point = { categoryId, latitude: 10.98, longitude: -74.8 };
const confirmation = { reportId, incidentId, confirmed: true };
const report = { ...point, incidentId: null, verificationStatus: 'VERIFIED' };
const incident = { categoryId, status: 'OPEN' };

describe('IncidentGroupingService', () => {
  const query = vi.fn();
  const transaction = vi.fn();
  const manager = { findOne: vi.fn(), query: vi.fn(), update: vi.fn() };
  const getAuthorizationContext = vi.fn();
  const service = new IncidentGroupingService(
    { query, transaction } as unknown as DataSource,
    {
      getAuthorizationContext,
      hasAllPermissions: AuthorizationService.prototype.hasAllPermissions.bind(
        AuthorizationService.prototype,
      ),
    } as unknown as AuthorizationService,
  );
  const suggest = () => service.suggestForReport(caller, reportId);
  const duplicates = () => service.suggestDuplicates(caller, point);
  const associate = () => service.associate(caller, confirmation);
  beforeEach(() => {
    vi.resetAllMocks();
    getAuthorizationContext.mockResolvedValue({
      permissions: caller.permissions,
    });
    query.mockResolvedValue([]);
    transaction.mockImplementation(
      (_level: string, fn: (em: EntityManager) => Promise<unknown>) =>
        fn(manager as unknown as EntityManager),
    );
    manager.findOne.mockImplementation(
      (target: typeof Incident | typeof Report) =>
        target === Incident ? incident : report,
    );
    manager.query.mockResolvedValue([{ eligible: true }]);
  });

  it.each([
    [suggest, PermissionName.REPORTS_READ],
    [suggest, PermissionName.REPORTS_MODERATE],
    [suggest, PermissionName.INCIDENTS_READ],
    [associate, PermissionName.REPORTS_READ],
    [associate, PermissionName.REPORTS_MODERATE],
    [associate, PermissionName.INCIDENTS_UPDATE],
    [duplicates, PermissionName.INCIDENTS_READ],
  ] as const)(
    'denies %s without %s before accessing resources',
    async (run, missing) => {
      getAuthorizationContext.mockResolvedValue({
        permissions: caller.permissions.filter((p) => p !== missing),
      });
      await expect(run()).rejects.toThrow(ForbiddenException);
      expect(query).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
    },
  );

  it.each([PermissionName.INCIDENTS_CREATE, PermissionName.INCIDENTS_UPDATE])(
    'allows duplicates with read and %s until revoked',
    async (permission) => {
      getAuthorizationContext
        .mockResolvedValueOnce({
          permissions: [PermissionName.INCIDENTS_READ, permission],
        })
        .mockResolvedValue({ permissions: [PermissionName.INCIDENTS_READ] });
      await expect(duplicates()).resolves.toEqual([]);
      await expect(duplicates()).rejects.toThrow(ForbiddenException);
      expect(query).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { radiusMeters: 0 },
    { radiusMeters: -1 },
    { radiusMeters: 2001 },
    { radiusMeters: Infinity },
    { radiusMeters: '500' },
    { limit: 0 },
    { limit: -1 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: NaN },
    { limit: '3' },
    { extra: true },
  ])('rejects invalid bounds %j', async (options) => {
    await expect(
      service.suggestForReport(caller, reportId, options),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.suggestDuplicates(caller, { ...point, ...options }),
    ).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    { latitude: 91 },
    { latitude: -91 },
    { latitude: null },
    { longitude: -181 },
    { longitude: 181 },
    { longitude: '5' },
    { categoryId: 'bad' },
    { excludeIncidentId: 'bad' },
  ])('rejects invalid duplicate search %j', async (patch) => {
    await expect(
      service.suggestDuplicates(caller, { ...point, ...patch }),
    ).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects invalid report identifiers and client-supplied origins', async () => {
    await expect(service.suggestForReport(caller, 'invalid')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.suggestForReport(caller, reportId, point),
    ).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    { confirmed: false },
    { confirmed: undefined },
    { confirmed: 'true' },
    { confirmed: 1 },
    { reportId: 'bad' },
    { incidentId: 'bad' },
    { distanceMeters: 1 },
    { userId: caller.id },
  ])('requires strict confirmation %j', async (patch) => {
    await expect(
      service.associate(caller, { ...confirmation, ...patch }),
    ).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('uses the stored origin and bounded, parameterized PostGIS search without writes', async () => {
    query.mockResolvedValueOnce([report]);
    await expect(suggest()).resolves.toEqual([]);
    expect(query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FROM reports'),
      [reportId],
    );
    const [sql, parameters] = query.mock.calls[1] as [string, unknown[]];
    expect(sql).toContain(
      'ST_SetSRID(ST_MakePoint($1::double precision, $2::double precision), 4326)::geography',
    );
    expect(sql).toContain('ST_DWithin(i.location, origin.location, $6');
    expect(sql).toContain('ST_Distance(i.location, origin.location)');
    expect(sql).toContain('i.category_id = $3::uuid AND i.status IN ($4, $5)');
    expect(sql).toContain('ORDER BY "distanceMeters" ASC, i.id ASC');
    expect(sql).toContain('LIMIT $8');
    expect(sql).not.toContain(categoryId);
    expect(parameters).toEqual([
      point.longitude,
      point.latitude,
      categoryId,
      'OPEN',
      'ACTIVE',
      500,
      null,
      20,
    ]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('binds optional exclusion and maximum search bounds', async () => {
    await service.suggestDuplicates(caller, {
      ...point,
      radiusMeters: 2000,
      limit: 100,
      excludeIncidentId: incidentId,
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('i.id <> $7::uuid'),
      [
        point.longitude,
        point.latitude,
        categoryId,
        'OPEN',
        'ACTIVE',
        2000,
        incidentId,
        100,
      ],
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'UNDER_REVIEW', 'REJECTED'])(
    'blocks %s reports for suggestions and confirmation',
    async (verificationStatus) => {
      const ineligible = { ...report, verificationStatus };
      query.mockResolvedValueOnce([ineligible]);
      manager.findOne
        .mockResolvedValueOnce(incident)
        .mockResolvedValueOnce(ineligible);
      await expect(suggest()).rejects.toThrow(ConflictException);
      expect(query).toHaveBeenCalledTimes(1);
      await expect(associate()).rejects.toThrow(ConflictException);
      expect(manager.update).not.toHaveBeenCalled();
    },
  );

  it('rejects missing reports and incidents', async () => {
    await expect(suggest()).rejects.toThrow(NotFoundException);
    manager.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(incident)
      .mockResolvedValueOnce(null);
    await expect(associate()).rejects.toThrow(NotFoundException);
    await expect(associate()).rejects.toThrow(NotFoundException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('locks incident before report and writes only the association', async () => {
    await expect(associate()).resolves.toEqual({ reportId, incidentId });
    expect(transaction).toHaveBeenCalledWith(
      'READ COMMITTED',
      expect.any(Function),
    );
    expect(manager.findOne).toHaveBeenNthCalledWith(
      1,
      Incident,
      expect.objectContaining({
        where: { id: incidentId },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(manager.findOne).toHaveBeenNthCalledWith(
      2,
      Report,
      expect.objectContaining({
        where: { id: reportId },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('ST_DWithin(i.location, r.location'),
      [incidentId, reportId, 2000],
    );
    expect(manager.update).toHaveBeenCalledWith(Report, reportId, {
      incidentId,
    });
  });

  it.each([
    { status: 'RESOLVED' },
    { status: 'CLOSED' },
    { categoryId: randomUUID() },
  ])('rejects incompatible incidents %j', async (patch) => {
    manager.findOne.mockResolvedValueOnce({ ...incident, ...patch });
    await expect(associate()).rejects.toThrow(ConflictException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('rechecks the distance before writing', async () => {
    manager.query.mockResolvedValue([{ eligible: false }]);
    await expect(associate()).rejects.toThrow(ConflictException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('excludes assigned reports and accepts only an identical retry without a write', async () => {
    const linked = { ...report, incidentId };
    query.mockResolvedValueOnce([linked]);
    await expect(suggest()).rejects.toThrow(ConflictException);
    manager.findOne
      .mockResolvedValueOnce(incident)
      .mockResolvedValueOnce(linked)
      .mockResolvedValueOnce(incident)
      .mockResolvedValueOnce(linked);
    await expect(associate()).resolves.toEqual({ reportId, incidentId });
    await expect(
      service.associate(caller, { ...confirmation, incidentId: randomUUID() }),
    ).rejects.toThrow(ConflictException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('sanitizes unexpected errors and preserves intentional exceptions', async () => {
    query.mockRejectedValueOnce(new Error('sensitive query'));
    await expect(duplicates()).rejects.toThrow(
      'Incident grouping is currently unavailable',
    );
    manager.update.mockRejectedValueOnce(new Error('sensitive update'));
    await expect(associate()).rejects.toThrow(InternalServerErrorException);
    const denied = new ForbiddenException('Access denied');
    getAuthorizationContext.mockRejectedValueOnce(denied);
    await expect(suggest()).rejects.toBe(denied);
  });
});
