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

import type { AuthorizationService } from '../auth/services/authorization.service.js';
import { IncidentCategory } from '../incident-categories/entities/incident-category.entity.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { Incident } from './entities/incident.entity.js';
import { IncidentSeverity } from './enums/incident-severity.enum.js';
import { IncidentStatus } from './enums/incident-status.enum.js';
import { IncidentsService } from './incidents.service.js';

const caller = {
  id: randomUUID(),
  roleId: randomUUID(),
  permissions: Object.values(PermissionName),
};
const id = randomUUID();
const input = {
  categoryId: randomUUID(),
  title: 'Street flooding',
  description: 'Water covers the street.',
  latitude: 10.9,
  longitude: -74.8,
  severity: IncidentSeverity.HIGH,
};
const createdAt = new Date('2026-01-01T00:00:00Z');
const resolvedAt = new Date('2026-02-01T00:00:00Z');
const stored = {
  id,
  categoryId: input.categoryId,
  title: input.title,
  description: input.description,
  severity: input.severity,
  location: { type: 'Point', coordinates: [-74.8, 10.9] },
  createdAt,
  updatedAt: createdAt,
  status: IncidentStatus.OPEN,
  resolvedAt: null,
  reports: [{ id: randomUUID() }],
};

describe('IncidentsService', () => {
  const findOne = vi.fn();
  const save = vi.fn();
  const update = vi.fn();
  const findOneByOrFail = vi.fn();
  const query = vi.fn();
  const manager = { findOne, save, update, findOneByOrFail, query };
  const transaction = vi.fn();
  const getAuthorizationContext = vi.fn();
  const service = new IncidentsService(
    { transaction } as unknown as DataSource,
    { getAuthorizationContext } as unknown as AuthorizationService,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    query.mockResolvedValue([{ conflict: false }]);
    getAuthorizationContext.mockResolvedValue({
      permissions: Object.values(PermissionName),
    });
    transaction.mockImplementation(
      (_level: string, operation: (em: EntityManager) => Promise<unknown>) =>
        operation(manager as unknown as EntityManager),
    );
    findOne.mockResolvedValue(stored);
    findOneByOrFail.mockResolvedValue(stored);
    save.mockResolvedValue(stored);
  });

  it.each([
    [
      'create',
      () => service.create(caller, input),
      PermissionName.INCIDENTS_CREATE,
    ],
    [
      'update',
      () => service.update(caller, id, { title: 'Changed' }),
      PermissionName.INCIDENTS_UPDATE,
    ],
    [
      'activate',
      () => service.activate(caller, id),
      PermissionName.INCIDENTS_UPDATE,
    ],
    [
      'resolve',
      () => service.resolve(caller, id),
      PermissionName.INCIDENTS_RESOLVE,
    ],
    [
      'close',
      () => service.close(caller, id),
      PermissionName.INCIDENTS_RESOLVE,
    ],
  ] as const)(
    'denies %s before any incident access despite caller claims',
    async (_name, run, required) => {
      getAuthorizationContext.mockResolvedValue({
        permissions: caller.permissions.filter((p) => p !== required),
      });
      await expect(run()).rejects.toThrow(ForbiddenException);
      expect(getAuthorizationContext).toHaveBeenCalledWith(caller.roleId);
      expect(transaction).not.toHaveBeenCalled();
      expect(findOne).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('rechecks permissions on the next call after revocation', async () => {
    getAuthorizationContext
      .mockResolvedValueOnce({ permissions: [PermissionName.INCIDENTS_CREATE] })
      .mockResolvedValueOnce({ permissions: [PermissionName.INCIDENTS_READ] });
    await service.create(caller, input);
    await expect(service.create(caller, input)).rejects.toThrow(
      ForbiddenException,
    );
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('creates an open incident with explicit fields and a stable response', async () => {
    const response = await service.create(caller, {
      ...input,
      title: '  Street flooding ',
      description: ' Water covers the street. ',
    });
    expect(transaction).toHaveBeenCalledWith(
      'READ COMMITTED',
      expect.any(Function),
    );
    expect(findOne).toHaveBeenCalledWith(
      IncidentCategory,
      expect.objectContaining({
        where: { id: input.categoryId, isActive: true },
        lock: { mode: 'pessimistic_read' },
      }),
    );
    expect(save).toHaveBeenCalledWith(Incident, {
      categoryId: input.categoryId,
      title: input.title,
      description: input.description,
      severity: 'HIGH',
      status: 'OPEN',
      resolvedAt: null,
      location: { type: 'Point', coordinates: [-74.8, 10.9] },
    });
    expect(response).toEqual({
      ...input,
      id,
      status: 'OPEN',
      resolvedAt: null,
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
    });
  });

  it.each([
    { categoryId: 'bad' },
    { title: undefined },
    { title: '' },
    { title: '  ' },
    { title: 'ab' },
    { title: 'a'.repeat(151) },
    { title: 42 },
    { description: undefined },
    { description: '   ' },
    { description: 'too short' },
    { description: 'a'.repeat(1001) },
    { severity: undefined },
    { severity: 'EXTREME' },
    { latitude: 91 },
    { latitude: -91 },
    { latitude: '10' },
    { longitude: 181 },
    { longitude: -181 },
    { longitude: null },
    { latitude: NaN },
    { longitude: Infinity },
  ])('rejects invalid creation fields %j', async (fields) => {
    await expect(
      service.create(caller, { ...input, ...fields }),
    ).rejects.toThrow(BadRequestException);
    expect(findOne).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    'id',
    'status',
    'createdAt',
    'updatedAt',
    'resolvedAt',
    'reports',
    'reportIds',
    'incident_id',
    'location',
    'permissions',
    'unknown',
  ])('rejects %s on creation and update', async (field) => {
    const extra = { [field]: 'unexpected' };
    await expect(
      service.create(caller, { ...input, ...extra }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update(caller, id, { title: 'Allowed', ...extra }),
    ).rejects.toThrow(BadRequestException);
    expect(findOne).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { title: undefined },
    { title: ' ' },
    { categoryId: 'bad' },
    { latitude: 0 },
    { longitude: 0 },
    { latitude: 5, longitude: 182 },
    { severity: null },
  ])('rejects invalid patch %j', async (patch) => {
    await expect(service.update(caller, id, patch)).rejects.toThrow(
      BadRequestException,
    );
    expect(findOne).not.toHaveBeenCalled();
  });

  it.each(['activate', 'resolve', 'close', 'update'] as const)(
    'rejects invalid IDs and unavailable incidents for %s',
    async (method) => {
      const run = (key: string) =>
        service[method](caller, key, { title: 'Changed' });
      await expect(run('bad')).rejects.toThrow(BadRequestException);
      expect(findOne).not.toHaveBeenCalled();
      findOne.mockResolvedValue(null);
      await expect(run(id)).rejects.toThrow(NotFoundException);
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('rejects unavailable categories before creation or reassignment', async () => {
    findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(stored)
      .mockResolvedValueOnce(null);
    await expect(service.create(caller, input)).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.update(caller, id, { categoryId: randomUUID() }),
    ).rejects.toThrow(NotFoundException);
    expect(save).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it.each([IncidentStatus.OPEN, IncidentStatus.ACTIVE])(
    'edits only information on %s incidents',
    async (status) => {
      const changes = {
        categoryId: randomUUID(),
        title: 'New title',
        description: 'Updated description',
        severity: IncidentSeverity.CRITICAL,
      };
      findOne
        .mockResolvedValueOnce({ ...stored, status })
        .mockResolvedValueOnce({ id: changes.categoryId });
      const location = { type: 'Point', coordinates: [0, 90] };
      findOneByOrFail.mockResolvedValue({
        ...stored,
        ...changes,
        location,
        status,
      });
      const response = await service.update(caller, id, {
        ...changes,
        longitude: 0,
        latitude: 90,
      });
      expect(findOne).toHaveBeenCalledWith(Incident, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      expect(findOne).toHaveBeenCalledWith(
        IncidentCategory,
        expect.objectContaining({
          where: { id: changes.categoryId, isActive: true },
          lock: { mode: 'pessimistic_read' },
        }),
      );
      expect(update.mock.calls[0]?.[2]).toStrictEqual({ ...changes, location });
      expect(response).toMatchObject({
        ...changes,
        id,
        status,
        longitude: 0,
        latitude: 90,
        createdAt: createdAt.toISOString(),
        resolvedAt: null,
      });
    },
  );

  it.each([IncidentStatus.RESOLVED, IncidentStatus.CLOSED])(
    'protects %s incidents from edits',
    async (status) => {
      findOne.mockResolvedValue({ ...stored, status, resolvedAt });
      await expect(
        service.update(caller, id, { title: 'Changed' }),
      ).rejects.toThrow(ConflictException);
      expect(update).not.toHaveBeenCalled();
    },
  );

  describe.each([
    ['activate', IncidentStatus.OPEN, IncidentStatus.ACTIVE],
    ['resolve', IncidentStatus.ACTIVE, IncidentStatus.RESOLVED],
    ['close', IncidentStatus.RESOLVED, IncidentStatus.CLOSED],
  ] as const)('%s', (method, from, to) => {
    it.each(Object.values(IncidentStatus))(
      'checks the locked %s state',
      async (status) => {
        const prior =
          status === IncidentStatus.RESOLVED || status === IncidentStatus.CLOSED
            ? resolvedAt
            : null;
        findOne.mockResolvedValue({ ...stored, status, resolvedAt: prior });
        const start = Date.now();
        const result = service[method](caller, id);
        if (status !== from) {
          await expect(result).rejects.toThrow(ConflictException);
          expect(update).not.toHaveBeenCalled();
          return;
        }
        const finalDate = method === 'resolve' ? new Date() : prior;
        findOneByOrFail.mockResolvedValue({
          ...stored,
          status: to,
          resolvedAt: finalDate,
        });
        await expect(result).resolves.toMatchObject({
          id,
          status: to,
          createdAt: createdAt.toISOString(),
          resolvedAt: finalDate?.toISOString() ?? null,
        });
        expect(findOne).toHaveBeenCalledWith(Incident, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        expect(update).toHaveBeenCalledWith(Incident, id, {
          status: to,
          resolvedAt: method === 'resolve' ? expect.any(Date) : undefined,
        });
        if (method === 'resolve') {
          const patch = update.mock.calls[0]?.[2] as { resolvedAt: Date };
          expect(patch.resolvedAt.getTime()).toBeGreaterThanOrEqual(start);
          expect(patch.resolvedAt.getTime()).toBeLessThanOrEqual(Date.now());
        }
      },
    );
  });

  it.each([save, getAuthorizationContext, transaction])(
    'hides unexpected failures from the response',
    async (dependency) => {
      dependency.mockRejectedValueOnce(new Error('sensitive SQL'));
      const result = service.create(caller, input);
      await expect(result).rejects.toThrow(InternalServerErrorException);
      await expect(result).rejects.toThrow(
        'Incident operation is currently unavailable',
      );
    },
  );

  it.each([{ categoryId: randomUUID() }, { longitude: 0, latitude: 0 }])(
    'rejects incompatible changes to grouped incidents %j',
    async (patch) => {
      query.mockResolvedValue([{ conflict: true }]);
      await expect(service.update(caller, id, patch)).rejects.toThrow(
        ConflictException,
      );
      expect(findOne).toHaveBeenCalledBefore(query);
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('allows unchanged grouping fields and information edits', async () => {
    await service.update(caller, id, {
      ...input,
      title: 'New title',
      description: 'New description',
      severity: IncidentSeverity.LOW,
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('r.incident_id'),
      [id, false, input.longitude, input.latitude],
    );
    expect(update).toHaveBeenCalledWith(
      Incident,
      id,
      expect.objectContaining({
        title: 'New title',
        description: 'New description',
        severity: IncidentSeverity.LOW,
      }),
    );
  });

  it('preserves intentional exceptions', async () => {
    const error = new ForbiddenException('Access denied');
    getAuthorizationContext.mockRejectedValueOnce(error);
    await expect(service.create(caller, input)).rejects.toBe(error);
  });
});
