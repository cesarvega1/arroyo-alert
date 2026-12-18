import { randomUUID } from 'node:crypto';
import {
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
import { IncidentsService } from '../src/modules/incidents/incidents.service.js';
import { ReportEvidence } from '../src/modules/reports/entities/report-evidence.entity.js';
import { Report } from '../src/modules/reports/entities/report.entity.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';
import { User } from '../src/modules/users/entities/user.entity.js';
import { deferred } from './helpers/deferred.js';

describe('IncidentsService (PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  let service: IncidentsService;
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
    const report = await db.manager.save(Report, {
      incidentId: id,
      userId,
      categoryId,
      description: input.description,
      location: incident.location,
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
