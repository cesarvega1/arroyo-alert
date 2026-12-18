import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, In, type EntitySubscriberInterface } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { seedSecurity } from '../src/database/seeds/security.seed.js';
import { IncidentCategory } from '../src/modules/incident-categories/entities/incident-category.entity.js';
import { Incident } from '../src/modules/incidents/entities/incident.entity.js';
import { IncidentSeverity } from '../src/modules/incidents/enums/incident-severity.enum.js';
import { IncidentGroupingService } from '../src/modules/incidents/incident-grouping.service.js';
import { IncidentsService } from '../src/modules/incidents/incidents.service.js';
import { ReportEvidence } from '../src/modules/reports/entities/report-evidence.entity.js';
import { Report } from '../src/modules/reports/entities/report.entity.js';
import { ReportVerificationStatus } from '../src/modules/reports/enums/report-verification-status.enum.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';
import { User } from '../src/modules/users/entities/user.entity.js';
import { deferred } from './helpers/deferred.js';

describe('IncidentsService (PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  let service: IncidentsService;
  let grouping: IncidentGroupingService;
  let caller: { id: string; roleId: string };
  let safeToClean = false;
  const categoryId = randomUUID();
  const alternative = randomUUID();
  const inactive = randomUUID();
  const categories = [categoryId, alternative, inactive];
  const userId = randomUUID();
  const input = {
    categoryId,
    title: 'Water on road',
    description: 'Street flooded after rain.',
    severity: IncidentSeverity.HIGH,
    latitude: 10.9685,
    longitude: -74.7813,
  };

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test')
      throw new Error('Unsafe testing environment');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    service = app.get(IncidentsService);
    grouping = app.get(IncidentGroupingService);
    const [identity] = await db.query<{ database: string; username: string }[]>(
      'SELECT current_database() AS database, current_user AS username',
    );
    if (
      identity?.database !== 'arroyo_alert_test' ||
      identity.username !== 'arroyo_test'
    )
      throw new Error('Unsafe testing database connection');
    await seedSecurity(db);
    const role = await db.manager.findOneByOrFail(Role, {
      name: RoleName.MODERATOR,
    });
    caller = { id: userId, roleId: role.id };
    safeToClean = true;
    await db.manager.insert(
      IncidentCategory,
      categories.map((id) => ({
        id,
        name: 'SERVICE_' + id,
        isActive: id !== inactive,
      })),
    );
    await db.manager.insert(User, {
      id: userId,
      roleId: role.id,
      fullName: 'Incident Test',
      email: userId + '@example.test',
      passwordHash: 'test-only',
    });
  });

  afterAll(async () => {
    try {
      if (safeToClean) {
        await db.transaction(async (manager) => {
          await manager.delete(Report, { userId });
          await manager.delete(Incident, { categoryId: In(categories) });
          await manager.delete(User, userId);
          await manager.delete(IncidentCategory, { id: In(categories) });
        });
      }
    } finally {
      await app?.close();
    }
  });

  async function active() {
    const { id } = await service.create(caller, input);
    await service.activate(caller, id);
    return id;
  }

  it('rejects a read-only caller before looking up the incident', async () => {
    const role = await db.manager.findOneByOrFail(Role, {
      name: RoleName.CITIZEN,
    });
    await expect(
      service.activate({ id: randomUUID(), roleId: role.id }, randomUUID()),
    ).rejects.toThrow(ForbiddenException);
  });

  it('persists geography and preserves report, evidence and timestamps through closure', async () => {
    const created = await service.create(caller, input);
    expect(created).toMatchObject({
      ...input,
      status: 'OPEN',
      resolvedAt: null,
    });
    const { id } = created;
    const incident = await db.manager.findOneByOrFail(Incident, { id });
    expect(incident.location).toEqual({
      type: 'Point',
      coordinates: [input.longitude, input.latitude],
    });
    expect(await db.manager.countBy(Report, { incidentId: id })).toBe(0);
    const edited = await service.update(caller, id, {
      title: '  Road blocked  ',
      categoryId: alternative,
      latitude: 0,
      longitude: -75,
    });
    expect(edited).toMatchObject({
      title: 'Road blocked',
      categoryId: alternative,
      latitude: 0,
      longitude: -75,
      status: 'OPEN',
    });
    const report = await db.manager.save(Report, {
      incidentId: id,
      userId,
      categoryId: alternative,
      verificationStatus: ReportVerificationStatus.VERIFIED,
      description: input.description,
      location: { type: 'Point', coordinates: [-75, 0] },
    });
    await db.manager.insert(ReportEvidence, {
      reportId: report.id,
      storageKey: randomUUID(),
      mimeType: 'image/jpeg',
      fileSize: '120',
    });
    const readReport = () =>
      db.manager.findOneOrFail(Report, {
        where: { id: report.id },
        relations: { evidences: true },
      });
    const before = await readReport();
    expect(before.evidences).toHaveLength(1);
    expect(await service.activate(caller, id)).toMatchObject({
      status: 'ACTIVE',
      resolvedAt: null,
    });
    await service.update(caller, id, { severity: IncidentSeverity.CRITICAL });
    const resolved = await service.resolve(caller, id);
    expect(resolved).toMatchObject({
      status: 'RESOLVED',
      resolvedAt: expect.any(String),
    });
    const closed = await service.close(caller, id);
    expect(closed).toEqual({
      ...resolved,
      status: 'CLOSED',
      updatedAt: expect.any(String),
    });
    expect(await db.manager.findOneByOrFail(Incident, { id })).toMatchObject({
      id,
      status: 'CLOSED',
      resolvedAt: new Date(resolved.resolvedAt!),
      createdAt: incident.createdAt,
      title: 'Road blocked',
      categoryId: alternative,
      severity: 'CRITICAL',
      description: input.description,
      location: { type: 'Point', coordinates: [-75, 0] },
    });
    expect(await readReport()).toEqual(before);
  });

  it.each([inactive, randomUUID()])(
    'rejects unavailable category %s on both writes',
    async (unavailable) => {
      await expect(
        service.create(caller, { ...input, categoryId: unavailable }),
      ).rejects.toThrow(NotFoundException);
      const { id } = await service.create(caller, input);
      await expect(
        service.update(caller, id, {
          title: 'Rejected',
          categoryId: unavailable,
        }),
      ).rejects.toThrow(NotFoundException);
      expect(await db.manager.findOneByOrFail(Incident, { id })).toMatchObject({
        categoryId,
        title: input.title,
      });
    },
  );

  it('rolls back status and timestamp when an error occurs after the SQL update', async () => {
    const id = await active();
    const prior = await db.manager.findOneByOrFail(Incident, { id });
    let updated = false;
    const subscriber: EntitySubscriberInterface<Incident> = {
      listenTo: () => Incident,
      afterUpdate() {
        updated = true;
        throw new Error('Simulated post-write failure');
      },
    };
    db.subscribers.push(subscriber);
    try {
      await expect(service.resolve(caller, id)).rejects.toThrow(
        InternalServerErrorException,
      );
    } finally {
      db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
    }
    expect(updated).toBe(true);
    expect(await db.manager.findOneByOrFail(Incident, { id })).toEqual(prior);
  });

  // Hold both transactions at BEGIN until two PostgreSQL sessions are ready.
  async function race(
    first: () => Promise<unknown>,
    second: () => Promise<unknown>,
  ) {
    const sessions = new Set<number>();
    const ready = deferred<void>();
    const barrier: EntitySubscriberInterface = {
      async afterTransactionStart({ manager }) {
        const [session] = await manager.query<{ pid: number }[]>(
          'SELECT pg_backend_pid() AS pid',
        );
        sessions.add(session.pid);
        if (sessions.size === 2) ready.resolve();
        await ready.promise;
      },
    };
    db.subscribers.push(barrier);
    const timeout = setTimeout(() => ready.resolve(), 3000);
    try {
      const results = await Promise.allSettled([first(), second()]);
      expect(sessions.size).toBe(2);
      return results;
    } finally {
      clearTimeout(timeout);
      db.subscribers.splice(db.subscribers.indexOf(barrier), 1);
    }
  }

  describe('Spatial grouping', () => {
    async function makeReport(
      verificationStatus = ReportVerificationStatus.VERIFIED,
      longitude = input.longitude,
      latitude = input.latitude,
    ) {
      const { id } = await db.manager.save(Report, {
        userId,
        categoryId,
        description: input.description,
        location: { type: 'Point', coordinates: [longitude, latitude] },
        verificationStatus,
      });
      return id;
    }
    const link = (reportId: string, incidentId: string) =>
      grouping.associate(caller, { reportId, incidentId, confirmed: true });
    const read = (id: string) =>
      db.manager.findOneOrFail(Report, {
        where: { id },
        relations: { evidences: true },
      });

    it('filters by radius, category and state, orders ties by UUID and only suggests', async () => {
      const origin = { categoryId, latitude: 0, longitude: 45 };
      const reportId = await makeReport(
        ReportVerificationStatus.VERIFIED,
        45,
        0,
      );
      const before = await read(reportId);
      const create = (longitude: number, category = categoryId) =>
        service.create(caller, {
          ...input,
          ...origin,
          longitude,
          categoryId: category,
        });
      const first = await create(45.001);
      const second = await create(45.001);
      await service.activate(caller, second.id);
      const farther = await create(45.004);
      await create(45.005);
      await create(45, alternative);
      for (const close of [false, true]) {
        const { id } = await create(45);
        await service.activate(caller, id);
        await service.resolve(caller, id);
        if (close) await service.close(caller, id);
      }
      const incidents = () =>
        db.manager.find(Incident, {
          where: { categoryId },
          order: { id: 'ASC' },
        });
      const beforeSearch = await incidents();
      const candidates = await grouping.suggestForReport(caller, reportId);
      const ordered = [first.id, second.id].sort((a, b) => a.localeCompare(b));
      expect(candidates.map((c) => c.id)).toEqual([...ordered, farther.id]);
      expect(candidates[0].distanceMeters).toBeCloseTo(111.31949, 3);
      expect(candidates[2].distanceMeters).toBeCloseTo(445.27796, 3);
      expect(candidates.find((c) => c.id === first.id)).toEqual({
        id: first.id,
        categoryId,
        title: input.title,
        status: 'OPEN',
        severity: 'HIGH',
        latitude: 0,
        longitude: 45.001,
        distanceMeters: expect.any(Number),
      });
      expect(
        await grouping.suggestForReport(caller, reportId, {
          radiusMeters: 100,
        }),
      ).toEqual([]);
      expect(
        await grouping.suggestForReport(caller, reportId, { limit: 1 }),
      ).toEqual(candidates.slice(0, 1));
      expect(
        await grouping.suggestDuplicates(caller, {
          ...origin,
          excludeIncidentId: ordered[0],
        }),
      ).toEqual(candidates.slice(1));
      expect(await read(reportId)).toEqual(before);
      expect(await incidents()).toEqual(beforeSearch);
    });

    it('requires permission and a real boolean confirmation even for a nearby report', async () => {
      const reportId = await makeReport();
      const incidentId = await active();
      const role = await db.manager.findOneByOrFail(Role, {
        name: RoleName.CITIZEN,
      });
      await expect(
        grouping.associate(
          { id: randomUUID(), roleId: role.id },
          { reportId, incidentId, confirmed: true },
        ),
      ).rejects.toThrow(ForbiddenException);
      for (const payload of [
        { reportId, incidentId },
        { reportId, incidentId, confirmed: false },
      ]) {
        await expect(grouping.associate(caller, payload)).rejects.toThrow(
          BadRequestException,
        );
      }
      expect((await read(reportId)).incidentId).toBeNull();
    });

    it('links once, preserves evidence and protects grouping fields while allowing other edits', async () => {
      const reportId = await makeReport();
      const { id } = await service.create(caller, input);
      const incident = await db.manager.findOneByOrFail(Incident, { id });
      await db.manager.insert(ReportEvidence, {
        reportId,
        storageKey: randomUUID(),
        mimeType: 'image/jpeg',
        fileSize: '512',
      });
      const before = await read(reportId);
      expect(before.evidences).toHaveLength(1);
      await expect(link(reportId, id)).resolves.toEqual({
        reportId,
        incidentId: id,
      });
      const linked = await read(reportId);
      expect(linked.updatedAt).toBeInstanceOf(Date);
      expect(linked).toEqual(
        Object.assign(new Report(), before, {
          incidentId: id,
          updatedAt: linked.updatedAt,
        }),
      );
      await expect(link(reportId, id)).resolves.toEqual({
        reportId,
        incidentId: id,
      });
      await expect(grouping.suggestForReport(caller, reportId)).rejects.toThrow(
        ConflictException,
      );
      await expect(link(reportId, await active())).rejects.toThrow(
        ConflictException,
      );
      expect(await db.manager.findOneByOrFail(Incident, { id })).toEqual(
        incident,
      );
      await expect(
        service.update(caller, id, { categoryId: alternative }),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.update(caller, id, {
          latitude: input.latitude,
          longitude: input.longitude + 0.0001,
        }),
      ).rejects.toThrow(ConflictException);
      const changes = {
        ...input,
        title: 'Updated title',
        description: 'Updated description',
        severity: IncidentSeverity.LOW,
      };
      expect(await service.update(caller, id, changes)).toMatchObject(changes);
      expect(await read(reportId)).toEqual(linked);
    });

    it.each([
      ReportVerificationStatus.PENDING,
      ReportVerificationStatus.UNDER_REVIEW,
      ReportVerificationStatus.REJECTED,
    ])('rejects %s reports', async (status) => {
      const reportId = await makeReport(status);
      await expect(grouping.suggestForReport(caller, reportId)).rejects.toThrow(
        ConflictException,
      );
      await expect(link(reportId, await active())).rejects.toThrow(
        ConflictException,
      );
      expect((await read(reportId)).incidentId).toBeNull();
    });

    it('rechecks category, distance and lifecycle after suggestions', async () => {
      const reportId = await makeReport(
        ReportVerificationStatus.VERIFIED,
        30,
        0,
      );
      const { id } = await service.create(caller, {
        ...input,
        longitude: 30,
        latitude: 0,
      });
      expect(await grouping.suggestForReport(caller, reportId)).toMatchObject([
        { id },
      ]);
      await service.update(caller, id, { categoryId: alternative });
      await expect(link(reportId, id)).rejects.toThrow(ConflictException);
      await service.update(caller, id, {
        categoryId,
        longitude: 30.019,
        latitude: 0,
      });
      await expect(link(reportId, id)).rejects.toThrow(ConflictException);
      await service.update(caller, id, { longitude: 30, latitude: 0 });
      await service.activate(caller, id);
      await service.resolve(caller, id);
      await expect(link(reportId, id)).rejects.toThrow(ConflictException);
      await service.close(caller, id);
      await expect(link(reportId, id)).rejects.toThrow(ConflictException);
      expect((await read(reportId)).incidentId).toBeNull();
    });

    it('uses the server cap independently of the default suggestion radius', async () => {
      const reportId = await makeReport(
        ReportVerificationStatus.VERIFIED,
        60,
        0,
      );
      const { id } = await service.create(caller, {
        ...input,
        longitude: 60.017,
        latitude: 0,
      });
      expect(await grouping.suggestForReport(caller, reportId)).toEqual([]);
      const candidates = await grouping.suggestForReport(caller, reportId, {
        radiusMeters: 2000,
      });
      expect(candidates).toMatchObject([{ id }]);
      expect(candidates[0].distanceMeters).toBeCloseTo(1892.43, 1);
      await expect(link(reportId, id)).resolves.toEqual({
        reportId,
        incidentId: id,
      });
    });

    it('rolls back a failure after writing the reference', async () => {
      const reportId = await makeReport();
      const id = await active();
      const before = await read(reportId);
      let written = false;
      const subscriber: EntitySubscriberInterface<Report> = {
        listenTo: () => Report,
        afterUpdate() {
          written = true;
          throw new Error('Simulated post-write failure');
        },
      };
      db.subscribers.push(subscriber);
      try {
        await expect(link(reportId, id)).rejects.toThrow(
          InternalServerErrorException,
        );
      } finally {
        db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
      }
      expect(written).toBe(true);
      expect(await read(reportId)).toEqual(before);
    });

    it('allows exactly one concurrent assignment to different incidents', async () => {
      const reportId = await makeReport();
      const first = await active();
      const second = await active();
      const results = await race(
        () => link(reportId, first),
        () => link(reportId, second),
      );
      const { incidentId } = await read(reportId);
      expect([first, second]).toContain(incidentId);
      expect(results).toEqual(
        expect.arrayContaining([
          { status: 'fulfilled', value: { reportId, incidentId } },
          { status: 'rejected', reason: expect.any(ConflictException) },
        ]),
      );
    });

    it('serializes assignment and resolution without adding links after resolution', async () => {
      const reportId = await makeReport();
      const id = await active();
      const [assignment, resolution] = await race(
        () => link(reportId, id),
        () => service.resolve(caller, id),
      );
      expect(resolution.status).toBe('fulfilled');
      expect(await db.manager.findOneByOrFail(Incident, { id })).toMatchObject({
        status: 'RESOLVED',
        resolvedAt: expect.any(Date),
      });
      if (assignment.status === 'rejected')
        expect(assignment.reason).toBeInstanceOf(ConflictException);
      expect((await read(reportId)).incidentId).toBe(
        assignment.status === 'fulfilled' ? id : null,
      );
      await expect(link(await makeReport(), id)).rejects.toThrow(
        ConflictException,
      );
    });

    it.each([{ categoryId: alternative }, { longitude: 0, latitude: 0 }])(
      'serializes assignment and incompatible edit %j',
      async (patch) => {
        const reportId = await makeReport();
        const id = await active();
        const [assignment, edit] = await race(
          () => link(reportId, id),
          () => service.update(caller, id, patch),
        );
        const current = await db.manager.findOneByOrFail(Incident, { id });
        if (assignment.status === 'fulfilled') {
          expect(edit).toMatchObject({
            status: 'rejected',
            reason: expect.any(ConflictException),
          });
          expect((await read(reportId)).incidentId).toBe(id);
          expect(current).toMatchObject({
            categoryId,
            location: { coordinates: [input.longitude, input.latitude] },
          });
        } else {
          expect(assignment.reason).toBeInstanceOf(ConflictException);
          expect(edit).toMatchObject({
            status: 'fulfilled',
            value: expect.objectContaining(patch),
          });
          expect((await read(reportId)).incidentId).toBeNull();
        }
      },
    );
  });

  it.each(['resolve', 'activate'] as const)(
    'serializes resolution against a concurrent %s',
    async (method) => {
      const id = await active();
      const results = await race(
        () => service.resolve(caller, id),
        () => service[method](caller, id),
      );
      const persisted = await db.manager.findOneByOrFail(Incident, { id });
      expect(persisted.status).toBe('RESOLVED');
      expect(persisted.resolvedAt).toBeInstanceOf(Date);
      expect(results).toEqual(
        expect.arrayContaining([
          {
            status: 'fulfilled',
            value: expect.objectContaining({
              status: 'RESOLVED',
              resolvedAt: persisted.resolvedAt?.toISOString(),
            }),
          },
          { status: 'rejected', reason: expect.any(ConflictException) },
        ]),
      );
    },
  );

  it('keeps both changes from concurrent partial updates', async () => {
    const id = await active();
    const results = await race(
      () => service.update(caller, id, { title: 'Changed title' }),
      () => service.update(caller, id, { severity: IncidentSeverity.LOW }),
    );
    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'fulfilled',
    ]);
    expect(await db.manager.findOneByOrFail(Incident, { id })).toMatchObject({
      title: 'Changed title',
      severity: 'LOW',
      status: 'ACTIVE',
      resolvedAt: null,
    });
  });
});
