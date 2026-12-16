import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/config/configuration/setup-app.js';
import { seedSecurity } from '../src/database/seeds/security.seed.js';
import { AuthorizationService } from '../src/modules/auth/services/authorization.service.js';
import { TokenService } from '../src/modules/auth/services/token.service.js';
import type { IncidentCategoryResponseDto } from '../src/modules/incident-categories/dto/incident-category-response.dto.js';
import { IncidentCategory } from '../src/modules/incident-categories/entities/incident-category.entity.js';
import { PermissionName } from '../src/modules/permissions/enums/permission-name.enum.js';
import type {
  NearbyReportResponseDto,
  ReportResponseDto,
} from '../src/modules/reports/dto/report-response.dto.js';
import { Report } from '../src/modules/reports/entities/report.entity.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';
import { User } from '../src/modules/users/entities/user.entity.js';

const CATEGORY_ENDPOINT = '/api/v1/incident-categories';
const REPORTS_ENDPOINT = '/api/v1/reports';
const NEARBY_ENDPOINT = `${REPORTS_ENDPOINT}/nearby`;
const CATEGORY_PREFIX = `TEST_REPORT_${randomUUID()}`;
const ACTIVE_CATEGORY_ID = randomUUID();
const SECOND_CATEGORY_ID = randomUUID();
const INACTIVE_CATEGORY_ID = randomUUID();
const CONCURRENT_CATEGORY_ID = randomUUID();
const CITIZEN_ID = randomUUID();
const OTHER_CITIZEN_ID = randomUUID();
const MODERATOR_ID = randomUUID();
const CATEGORY_IDS: string[] = [
  ACTIVE_CATEGORY_ID,
  SECOND_CATEGORY_ID,
  INACTIVE_CATEGORY_ID,
  CONCURRENT_CATEGORY_ID,
];
const USER_IDS = [CITIZEN_ID, OTHER_CITIZEN_ID, MODERATOR_ID];

const REPORT_INPUT = {
  categoryId: ACTIVE_CATEGORY_ID,
  description: 'Strong water current covering the street.',
  latitude: 10.9685,
  longitude: -74.7813,
};

const ORIGIN = { latitude: 0, longitude: -137.594 };

describe('Reports API (e2e)', () => {
  let app: INestApplication<Server> | undefined;
  let dataSource: DataSource;
  let server: Server;
  let canCleanFixtures = false;
  let citizenRoleId: string;
  let citizenToken: string;
  let moderatorToken: string;

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Unsafe testing environment');
    }

    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<INestApplication<Server>>();
    setupApp(app);
    await app.init();
    server = app.getHttpServer();
    dataSource = app.get(DataSource);

    const [identity] = await dataSource.query<
      { database: string; username: string }[]
    >('SELECT current_database() AS database, current_user AS username');
    if (
      identity?.database !== 'arroyo_alert_test' ||
      identity.username !== 'arroyo_test'
    ) {
      throw new Error('Unsafe testing database connection');
    }

    await seedSecurity(dataSource);
    const citizenRole = await dataSource.manager.findOneByOrFail(Role, {
      name: RoleName.CITIZEN,
    });
    const moderatorRole = await dataSource.manager.findOneByOrFail(Role, {
      name: RoleName.MODERATOR,
    });
    citizenRoleId = citizenRole.id;

    await dataSource.transaction(async (manager) => {
      await manager.insert(
        User,
        USER_IDS.map((id) => ({
          id,
          roleId: id === MODERATOR_ID ? moderatorRole.id : citizenRole.id,
          fullName: 'Report API fixture',
          email: `${id}@example.test`,
          passwordHash: 'test-only-password-hash',
        })),
      );
      await manager.insert(IncidentCategory, [
        {
          id: SECOND_CATEGORY_ID,
          name: `${CATEGORY_PREFIX}_B`,
          description: null,
        },
        {
          id: ACTIVE_CATEGORY_ID,
          name: `${CATEGORY_PREFIX}_A`,
          description: 'Active fixture',
        },
        {
          id: INACTIVE_CATEGORY_ID,
          name: `${CATEGORY_PREFIX}_INACTIVE`,
          isActive: false,
        },
        { id: CONCURRENT_CATEGORY_ID, name: `${CATEGORY_PREFIX}_CONCURRENT` },
      ]);
    });
    canCleanFixtures = true;

    const tokens = app.get(TokenService);
    [citizenToken, moderatorToken] = await Promise.all([
      tokens.generateAccessToken(CITIZEN_ID),
      tokens.generateAccessToken(MODERATOR_ID),
    ]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (canCleanFixtures) {
      await dataSource.manager.delete(Report, { userId: In(USER_IDS) });
    }
  });

  afterAll(async () => {
    try {
      if (canCleanFixtures) {
        await dataSource.transaction(async (manager) => {
          await manager.delete(Report, { userId: In(USER_IDS) });
          await manager.delete(User, { id: In(USER_IDS) });
          await manager.delete(IncidentCategory, { id: In(CATEGORY_IDS) });
        });
      }
    } finally {
      await app?.close();
    }
  });

  function restrictCitizenPermissions(permissions: PermissionName[]) {
    if (!app) {
      throw new Error('Missing fixture application');
    }
    vi.spyOn(
      app.get(AuthorizationService),
      'getAuthorizationContext',
    ).mockResolvedValue({
      roleId: citizenRoleId,
      roleName: RoleName.CITIZEN,
      permissions,
    });
  }

  function submit(input: Record<string, unknown>, token = citizenToken) {
    return request(server)
      .post(REPORTS_ENDPOINT)
      .set('Authorization', `Bearer ${token}`)
      .send(input);
  }

  function nearby(
    token = citizenToken,
    query: Record<string, number | string> = ORIGIN,
  ) {
    return request(server)
      .get(NEARBY_ENDPOINT)
      .set('Authorization', `Bearer ${token}`)
      .query(query);
  }

  async function insertReports(
    fixtures: { userId: string; latitude: number }[],
  ): Promise<string[]> {
    const reports = fixtures.map(({ userId, latitude }) => ({
      id: randomUUID(),
      userId,
      categoryId: ACTIVE_CATEGORY_ID,
      description: 'Spatial test fixture',
      location: {
        type: 'Point' as const,
        coordinates: [ORIGIN.longitude, latitude],
      },
    }));
    await dataSource.manager.insert(Report, reports);
    return reports.map(({ id }) => id);
  }

  describe('Active category catalog', () => {
    it('returns only active categories, ordered and mapped to the catalog shape', async () => {
      const response = await request(server)
        .get(CATEGORY_ENDPOINT)
        .set('Authorization', `Bearer ${citizenToken}`)
        .expect(200);
      const categories = (
        response.body as IncidentCategoryResponseDto[]
      ).filter(({ id }) => CATEGORY_IDS.includes(id));
      expect(categories).toEqual([
        {
          id: ACTIVE_CATEGORY_ID,
          name: `${CATEGORY_PREFIX}_A`,
          description: 'Active fixture',
        },
        {
          id: SECOND_CATEGORY_ID,
          name: `${CATEGORY_PREFIX}_B`,
          description: null,
        },
        {
          id: CONCURRENT_CATEGORY_ID,
          name: `${CATEGORY_PREFIX}_CONCURRENT`,
          description: null,
        },
      ]);
    });

    it('requires authentication', async () => {
      await request(server).get(CATEGORY_ENDPOINT).expect(401);
    });

    it('requires reports.create', async () => {
      restrictCitizenPermissions([PermissionName.REPORTS_READ_OWN]);
      await request(server)
        .get(CATEGORY_ENDPOINT)
        .set('Authorization', `Bearer ${citizenToken}`)
        .expect(403);
    });
  });

  describe('Create report', () => {
    it('assigns the owner, persists longitude first and returns only report response fields', async () => {
      const response = await submit({
        ...REPORT_INPUT,
        description: ` ${REPORT_INPUT.description} `,
      }).expect(201);
      const body = response.body as ReportResponseDto;
      const stored = await dataSource.manager.findOneByOrFail(Report, {
        id: body.id,
      });

      expect(body).toEqual({
        ...REPORT_INPUT,
        id: stored.id,
        verificationStatus: 'PENDING',
        severity: null,
        createdAt: stored.createdAt.toISOString(),
        updatedAt: stored.updatedAt.toISOString(),
      });
      expect(stored.userId).toBe(CITIZEN_ID);
      expect(stored.verificationStatus).toBe('PENDING');
      expect(stored.severity).toBeNull();
      expect(stored.location).toEqual({
        type: 'Point',
        coordinates: [REPORT_INPUT.longitude, REPORT_INPUT.latitude],
      });
    });

    it.each([INACTIVE_CATEGORY_ID, randomUUID()])(
      'returns the same 404 for unavailable category %s',
      async (categoryId) => {
        const response = await submit({ ...REPORT_INPUT, categoryId }).expect(
          404,
        );
        expect(response.body).toMatchObject({
          message: 'Incident category is unavailable',
        });
        await expect(
          dataSource.manager.countBy(Report, { userId: CITIZEN_ID }),
        ).resolves.toBe(0);
      },
    );

    it('observes a category deactivation that holds the row lock first', async () => {
      const connection = dataSource.createQueryRunner();
      await connection.connect();
      await connection.startTransaction();

      try {
        const [owner] = await connection.manager.query<{ pid: number }[]>(
          'SELECT pg_backend_pid() AS pid',
        );
        await connection.manager.update(
          IncidentCategory,
          CONCURRENT_CATEGORY_ID,
          { isActive: false },
        );

        const reportRequest = submit({
          ...REPORT_INPUT,
          categoryId: CONCURRENT_CATEGORY_ID,
        }).then((response) => response);
        let requestBlocked = false;
        try {
          for (let attempt = 0; attempt < 40 && !requestBlocked; attempt++) {
            const [waiter] = await dataSource.query<{ blocked: boolean }[]>(
              `
              SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))
              ) AS blocked
            `,
              [owner.pid],
            );
            requestBlocked = waiter.blocked;
            if (!requestBlocked) {
              await setTimeout(25);
            }
          }
          await connection.commitTransaction();
        } finally {
          if (connection.isTransactionActive) {
            await connection.rollbackTransaction();
          }
          const response = await reportRequest;
          expect(response.status).toBe(404);
        }
        expect(requestBlocked).toBe(true);
      } finally {
        try {
          if (connection.isTransactionActive) {
            await connection.rollbackTransaction();
          }
        } finally {
          await connection.release();
          await dataSource.manager.update(
            IncidentCategory,
            CONCURRENT_CATEGORY_ID,
            { isActive: true },
          );
        }
      }
    });

    it.each([
      { categoryId: 'invalid' },
      { description: '  ' },
      { description: 'x'.repeat(1001) },
      { latitude: '10.9685' },
      { latitude: 91 },
      { longitude: -181 },
      { userId: OTHER_CITIZEN_ID },
      { verificationStatus: 'VERIFIED' },
      { severity: 'HIGH' },
      { unexpected: true },
    ])('rejects invalid or server-controlled input %j', async (invalid) => {
      const response = await submit({ ...REPORT_INPUT, ...invalid }).expect(
        400,
      );
      expect(response.body).toMatchObject({ message: expect.any(Array) });
    });

    it('rejects missing or invalid authentication', async () => {
      await request(server)
        .post(REPORTS_ENDPOINT)
        .send(REPORT_INPUT)
        .expect(401);
      await submit(REPORT_INPUT, 'invalid-token').expect(401);
    });

    it('requires reports.create', async () => {
      restrictCitizenPermissions([PermissionName.REPORTS_READ_OWN]);
      await submit(REPORT_INPUT).expect(403);
    });

    it('conceals database error details in the HTTP response', async () => {
      const secret = 'test-only sensitive driver details';
      vi.spyOn(dataSource, 'transaction').mockRejectedValueOnce(
        new Error(secret),
      );
      const response = await submit(REPORT_INPUT).expect(500);
      expect(response.body).toMatchObject({
        message: 'Report creation is currently unavailable',
      });
      expect(response.text).not.toContain(secret);
    });
  });

  describe('Nearby reports', () => {
    it('filters out reports outside the default radius and sorts meter distances and ties', async () => {
      const [farther, tiedA, tiedB] = await insertReports([
        { userId: CITIZEN_ID, latitude: 0.005 },
        { userId: CITIZEN_ID, latitude: 0.001 },
        { userId: CITIZEN_ID, latitude: 0.001 },
        { userId: CITIZEN_ID, latitude: 0.02 },
      ]);
      const response = await nearby()
        .expect('Cache-Control', 'no-store')
        .expect(200);
      const results = response.body as NearbyReportResponseDto[];

      expect(results.map(({ id }) => id)).toEqual(
        [[tiedA, tiedB].sort(), farther].flat(),
      );
      expect(results[0].distanceMeters).toBeCloseTo(110.57, 1);
      expect(results[1].distanceMeters).toBe(results[0].distanceMeters);
      expect(results[2].distanceMeters).toBeGreaterThan(
        results[1].distanceMeters,
      );
      expect(results[0].latitude).toBe(0.001);
      expect(results[0].longitude).toBe(ORIGIN.longitude);
    });

    it('includes reports within the maximum radius and excludes farther reports', async () => {
      const [included] = await insertReports([
        { userId: CITIZEN_ID, latitude: 0.08 },
        { userId: CITIZEN_ID, latitude: 0.1 },
      ]);
      const response = await nearby(citizenToken, {
        ...ORIGIN,
        radiusMeters: 10000,
      }).expect(200);
      expect(response.body).toMatchObject([{ id: included }]);
      expect(response.body).toHaveLength(1);
    });

    it('limits results to 50 by default and 100 at the allowed maximum', async () => {
      await insertReports(
        Array.from({ length: 101 }, () => ({
          userId: CITIZEN_ID,
          latitude: 0.001,
        })),
      );
      const defaultLimit = await nearby().expect(200);
      const maximumLimit = await nearby(citizenToken, {
        ...ORIGIN,
        limit: 100,
      }).expect(200);

      expect(defaultLimit.body).toHaveLength(50);
      expect(maximumLimit.body).toHaveLength(100);
      expect(
        (maximumLimit.body as NearbyReportResponseDto[]).slice(0, 50),
      ).toEqual(defaultLimit.body);
    });

    it.each([false, true])(
      'applies ownership before the limit with only reports.read_own overridden: %s',
      async (ownPermissionOnly) => {
        if (ownPermissionOnly) {
          restrictCitizenPermissions([PermissionName.REPORTS_READ_OWN]);
        }
        const [own, other] = await insertReports([
          { userId: CITIZEN_ID, latitude: 0.005 },
          { userId: OTHER_CITIZEN_ID, latitude: 0.001 },
        ]);

        const response = await nearby(citizenToken, {
          ...ORIGIN,
          limit: 1,
        }).expect(200);

        expect(
          (response.body as NearbyReportResponseDto[]).map(({ id }) => id),
        ).toEqual([own]);
        expect(response.text).not.toContain(other);
        expect(response.text).not.toContain(OTHER_CITIZEN_ID);
        expect(response.text).not.toContain('userId');
      },
    );

    it('lets a moderator read across owners without exposing their identity', async () => {
      const [own, other] = await insertReports([
        { userId: CITIZEN_ID, latitude: 0.005 },
        { userId: OTHER_CITIZEN_ID, latitude: 0.001 },
      ]);

      const response = await nearby(moderatorToken).expect(200);
      const ids = (response.body as NearbyReportResponseDto[])
        .map(({ id }) => id)
        .filter((id) => id === own || id === other);

      expect(ids).toEqual([other, own]);
      expect(response.text).not.toContain(CITIZEN_ID);
      expect(response.text).not.toContain(OTHER_CITIZEN_ID);
      expect(response.text).not.toContain('userId');
    });

    it.each([
      { longitude: ORIGIN.longitude },
      { ...ORIGIN, latitude: '' },
      { ...ORIGIN, longitude: 'Infinity' },
      { ...ORIGIN, latitude: 91 },
      { ...ORIGIN, radiusMeters: 10001 },
      { ...ORIGIN, radiusMeters: -1 },
      { ...ORIGIN, limit: 101 },
      { ...ORIGIN, limit: 1.5 },
      { ...ORIGIN, userId: OTHER_CITIZEN_ID },
      { ...ORIGIN, longitude: '0); SELECT 1' },
    ])('rejects invalid spatial input %j', async (query) => {
      const response = await nearby(citizenToken, query).expect(400);
      expect(response.body).toMatchObject({ message: expect.any(Array) });
    });

    it('rejects repeated query parameters', async () => {
      await nearby(citizenToken).query('limit=1&limit=2').expect(400);
    });

    it('requires valid authentication', async () => {
      await request(server).get(NEARBY_ENDPOINT).query(ORIGIN).expect(401);
      await nearby('invalid-token').expect(401);
    });

    it('denies callers without either read permission', async () => {
      restrictCitizenPermissions([PermissionName.REPORTS_CREATE]);
      await nearby().expect(403);
    });
  });
});
