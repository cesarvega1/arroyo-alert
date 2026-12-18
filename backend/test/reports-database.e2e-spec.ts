import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, In } from 'typeorm';
import type { Point, QueryRunner } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { AppModule } from '../src/app.module.js';
import { CreateReportsTables1797445383627 } from '../src/database/migrations/1797445383627-CreateReportsTables.js';
import { CreateIncidents1797552000000 } from '../src/database/migrations/1797552000000-CreateIncidents.js';
import { seedIncidentCategories } from '../src/database/seeds/incident-categories.seed.js';
import { IncidentCategory } from '../src/modules/incident-categories/entities/incident-category.entity.js';
import { Incident } from '../src/modules/incidents/entities/incident.entity.js';
import { IncidentSeverity } from '../src/modules/incidents/enums/incident-severity.enum.js';
import { ReportEvidence } from '../src/modules/reports/entities/report-evidence.entity.js';
import { Report } from '../src/modules/reports/entities/report.entity.js';
import { ReportSeverity } from '../src/modules/reports/enums/report-severity.enum.js';
import { ReportVerificationStatus } from '../src/modules/reports/enums/report-verification-status.enum.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { User } from '../src/modules/users/entities/user.entity.js';

const LOCATION: Point = { type: 'Point', coordinates: [-74.7813, 10.9685] };
const CATEGORY_NAMES = [
  'STRONG_CURRENT',
  'FLOODING',
  'WATER_ACCUMULATION',
  'VEHICLE_AFFECTED',
  'DRAINAGE_BLOCKAGE',
  'OTHER',
];

describe('Reports database (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let queryRunner: QueryRunner;

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Unsafe testing environment');
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);

    const [identity]: { database: string; username: string }[] =
      await dataSource.query(
        'SELECT current_database() AS database, current_user AS username',
      );

    if (
      identity?.database !== 'arroyo_alert_test' ||
      identity?.username !== 'arroyo_test'
    ) {
      throw new Error('Unsafe testing database connection');
    }
  });

  beforeEach(async () => {
    queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
  });

  afterEach(async () => {
    if (queryRunner && !queryRunner.isReleased) {
      try {
        if (queryRunner.isTransactionActive) {
          await queryRunner.rollbackTransaction();
        }
      } finally {
        await queryRunner.release();
      }
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  async function createCategory(): Promise<IncidentCategory> {
    return queryRunner.manager.save(IncidentCategory, {
      name: `TEST_${randomUUID()}`,
    });
  }

  async function createReportData() {
    const { manager } = queryRunner;
    const role = await manager.save(Role, { name: `TEST_${randomUUID()}` });
    const user = await manager.save(User, {
      roleId: role.id,
      fullName: 'Reports Integration Test User',
      email: `${randomUUID()}@example.test`,
      passwordHash: 'test-only-password-hash',
    });
    const category = await createCategory();
    return {
      userId: user.id,
      categoryId: category.id,
      description: 'Water covering a street.',
      location: LOCATION,
    };
  }

  it('registers the reports migration and creates the spatial and lookup indexes', async () => {
    const migrations: { name: string }[] = await queryRunner.query(
      'SELECT name FROM typeorm_migrations',
    );
    expect(migrations).toContainEqual({
      name: new CreateReportsTables1797445383627().name,
    });

    const indexes: { indexname: string; indexdef: string }[] =
      await queryRunner.query(`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = current_schema()
        AND tablename IN ('reports', 'report_evidences')
    `);
    expect(indexes).toEqual(
      expect.arrayContaining([
        {
          indexname: 'IDX_reports_location',
          indexdef: expect.stringContaining('USING gist (location)'),
        },
        ...[
          ['IDX_reports_user_id', 'user_id'],
          ['IDX_reports_category_id', 'category_id'],
          ['IDX_reports_verification_status', 'verification_status'],
          ['IDX_reports_created_at', 'created_at'],
          ['IDX_report_evidences_report_id', 'report_id'],
        ].map(([indexname, column]) => ({
          indexname,
          indexdef: expect.stringContaining(`USING btree (${column})`),
        })),
      ]),
    );
  });

  it('persists a longitude-first geography point with defaults and parent relations', async () => {
    const { manager } = queryRunner;
    const data = await createReportData();
    const { id } = await manager.save(Report, data);

    const report = await manager.findOneOrFail(Report, {
      where: { id },
      relations: { user: true, category: true },
    });
    const points: { longitude: number; latitude: number; srid: number }[] =
      await queryRunner.query(
        `
        SELECT ST_X(location::geometry) AS longitude, ST_Y(location::geometry) AS latitude,
          ST_SRID(location) AS srid
        FROM reports WHERE id = $1
      `,
        [id],
      );

    expect(report.location).toEqual(LOCATION);
    expect(points).toEqual([
      { longitude: -74.7813, latitude: 10.9685, srid: 4326 },
    ]);
    expect(report.verificationStatus).toBe(ReportVerificationStatus.PENDING);
    expect(report.severity).toBeNull();
    expect(report.createdAt).toBeInstanceOf(Date);
    expect(report.updatedAt).toBeInstanceOf(Date);
    expect(report.user.id).toBe(data.userId);
    expect(report.category.id).toBe(data.categoryId);
  });

  it.each([
    [ReportVerificationStatus.PENDING, ReportSeverity.CRITICAL],
    [ReportVerificationStatus.UNDER_REVIEW, ReportSeverity.HIGH],
    [ReportVerificationStatus.VERIFIED, ReportSeverity.MEDIUM],
    [ReportVerificationStatus.REJECTED, ReportSeverity.LOW],
  ])(
    'persists verification %s independently of severity %s',
    async (verificationStatus, severity) => {
      const { manager } = queryRunner;
      const { id } = await manager.save(Report, {
        ...(await createReportData()),
        verificationStatus,
        severity,
      });
      await expect(
        manager.findOneByOrFail(Report, { id }),
      ).resolves.toMatchObject({ verificationStatus, severity });
    },
  );

  it.each([
    ['verification_status', 'CRITICAL', 'CK_reports_verification_status'],
    ['severity', 'VERIFIED', 'CK_reports_severity'],
  ])(
    'rejects invalid values in %s',
    async (column, invalidValue, constraint) => {
      const { id } = await queryRunner.manager.save(
        Report,
        await createReportData(),
      );
      await expect(
        queryRunner.query(`UPDATE reports SET ${column} = $1 WHERE id = $2`, [
          invalidValue,
          id,
        ]),
      ).rejects.toMatchObject({ driverError: { code: '23514', constraint } });
    },
  );

  it('requires a verification status', async () => {
    const { id } = await queryRunner.manager.save(
      Report,
      await createReportData(),
    );
    await expect(
      queryRunner.query(
        'UPDATE reports SET verification_status = NULL WHERE id = $1',
        [id],
      ),
    ).rejects.toMatchObject({
      driverError: { code: '23502', column: 'verification_status' },
    });
  });

  it.each([
    ['userId', 'FK_reports_user_id'],
    ['categoryId', 'FK_reports_category_id'],
  ])(
    'rejects a report with a missing %s reference',
    async (property, constraint) => {
      const data = await createReportData();
      await expect(
        queryRunner.manager.insert(Report, {
          ...data,
          [property]: randomUUID(),
        }),
      ).rejects.toMatchObject({ driverError: { code: '23503', constraint } });
    },
  );

  it('rejects duplicate category names', async () => {
    const { name } = await createCategory();
    await expect(
      queryRunner.manager.insert(IncidentCategory, { name }),
    ).rejects.toMatchObject({ driverError: { code: '23505' } });
  });

  it.each([
    ['user', 'FK_reports_user_id'],
    ['category', 'FK_reports_category_id'],
  ])('restricts deletion of a referenced %s', async (parent, constraint) => {
    const { manager } = queryRunner;
    const { userId, categoryId } = await manager.save(
      Report,
      await createReportData(),
    );
    const deletion =
      parent === 'user'
        ? manager.delete(User, userId)
        : manager.delete(IncidentCategory, categoryId);
    await expect(deletion).rejects.toMatchObject({
      driverError: { code: '23503', constraint },
    });
  });

  describe('Incidents', () => {
    async function createIncident() {
      const category = await createCategory();
      return queryRunner.manager.save(Incident, {
        categoryId: category.id,
        title: 'Flooding',
        description: 'Water covering a street.',
        location: LOCATION,
        severity: IncidentSeverity.HIGH,
      });
    }

    it('registers the migration and indexes the spatial and lookup columns', async () => {
      expect(
        await queryRunner.query('SELECT name FROM typeorm_migrations'),
      ).toContainEqual({
        name: new CreateIncidents1797552000000().name,
      });
      const indexes: { indexname: string; indexdef: string }[] =
        await queryRunner.query(
          "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename IN ('incidents', 'reports')",
        );
      for (const [table, column, method] of [
        ['incidents', 'category_id', 'btree'],
        ['incidents', 'status', 'btree'],
        ['incidents', 'created_at', 'btree'],
        ['incidents', 'location', 'gist'],
        ['reports', 'incident_id', 'btree'],
      ]) {
        expect(indexes).toContainEqual({
          indexname: `IDX_${table}_${column}`,
          indexdef: expect.stringContaining(
            `.${table} USING ${method} (${column})`,
          ),
        });
      }
    });

    it('loads both sides of the associations and preserves independent defaults', async () => {
      const { manager } = queryRunner;
      const { id, categoryId } = await createIncident();
      const report = await manager.save(Report, {
        ...(await createReportData()),
        categoryId,
      });
      expect(
        await manager.findOneOrFail(Report, {
          where: { id: report.id },
          relations: { incident: true },
        }),
      ).toMatchObject({ incidentId: null, incident: null });
      await manager.update(Report, report.id, { incidentId: id });
      const category = await manager.findOneOrFail(IncidentCategory, {
        where: { id: categoryId },
        relations: {
          incidents: { category: true, reports: { incident: true } },
        },
      });
      expect(category.incidents).toMatchObject([
        {
          id,
          category: { id: categoryId },
          location: LOCATION,
          severity: 'HIGH',
          status: 'OPEN',
          createdAt: expect.any(Date),
          updatedAt: expect.any(Date),
          resolvedAt: null,
          reports: [
            {
              id: report.id,
              incident: { id },
              severity: null,
              verificationStatus: 'PENDING',
            },
          ],
        },
      ]);
      expect(
        await queryRunner.query(
          'SELECT ST_X(location::geometry) AS lon, ST_Y(location::geometry) AS lat, ST_SRID(location) AS srid FROM incidents WHERE id = $1',
          [id],
        ),
      ).toEqual([{ lon: -74.7813, lat: 10.9685, srid: 4326 }]);
    });

    it('requires an explicit severity', async () => {
      const category = await createCategory();
      await expect(
        queryRunner.manager.insert(Incident, {
          categoryId: category.id,
          title: 'Flood',
          description: 'Water',
          location: LOCATION,
        }),
      ).rejects.toMatchObject({ code: '23502', column: 'severity' });
    });

    it.each(['severity', 'status'])('rejects an unknown %s', async (column) => {
      const { id } = await createIncident();
      await expect(
        queryRunner.query(
          `UPDATE incidents SET "${column}" = 'UNKNOWN' WHERE id = $1`,
          [id],
        ),
      ).rejects.toMatchObject({
        code: '23514',
        constraint: `CK_incidents_${column}`,
      });
    });

    it.each(['missing parent', 'delete parent'])(
      'protects the incident category FK (%s)',
      async (action) => {
        const { id, categoryId } = await createIncident();
        await expect(
          action === 'missing parent'
            ? queryRunner.manager.update(Incident, id, {
                categoryId: randomUUID(),
              })
            : queryRunner.manager.delete(IncidentCategory, categoryId),
        ).rejects.toMatchObject({
          code: '23503',
          constraint: 'FK_incidents_category_id',
        });
      },
    );

    it.each(['missing parent', 'delete parent'])(
      'protects the report incident FK (%s)',
      async (action) => {
        const { manager } = queryRunner;
        const { id } = await createIncident();
        const report = await manager.save(Report, {
          ...(await createReportData()),
          incidentId: id,
        });
        await expect(
          action === 'missing parent'
            ? manager.update(Report, report.id, { incidentId: randomUUID() })
            : manager.delete(Incident, id),
        ).rejects.toMatchObject({
          code: '23503',
          constraint: 'FK_reports_incident_id',
        });
      },
    );

    it(
      'preserves existing report data across rollback and reapplication',
      { timeout: 30000 },
      async () => {
        // DDL runs inside the same rolled-back transaction as the fixtures.
        const migration = new CreateIncidents1797552000000();
        const { manager } = queryRunner;
        const data = await createReportData();
        const report = await manager.save(Report, data);
        const evidence = await manager.save(ReportEvidence, {
          reportId: report.id,
          storageKey: 'test/photo.jpg',
          mimeType: 'image/jpeg',
          fileSize: '120',
        });
        const snapshot = () =>
          queryRunner.query(
            `
        SELECT to_jsonb(r) - 'incident_id' AS report, to_jsonb(e) AS evidence,
               to_jsonb(c) AS category, u.id AS user_id, roles.id AS role_id
        FROM reports r JOIN report_evidences e ON e.report_id = r.id
        JOIN incident_categories c ON c.id = r.category_id
        JOIN users u ON u.id = r.user_id JOIN roles ON roles.id = u.role_id
        WHERE e.id = $1`,
            [evidence.id],
          );
        const before: unknown[] = await snapshot();
        expect(before).toHaveLength(1);
        const incident = await createIncident();
        await manager.update(Report, report.id, { incidentId: incident.id });
        await migration.down(queryRunner);
        expect(await snapshot()).toEqual(before);
        expect(await queryRunner.hasTable('incidents')).toBe(false);
        expect(await queryRunner.hasColumn('reports', 'incident_id')).toBe(
          false,
        );
        await migration.up(queryRunner);
        expect(await snapshot()).toEqual(before);
        expect(
          await manager.findOneByOrFail(Report, { id: report.id }),
        ).toMatchObject({ ...data, incidentId: null });
      },
    );
  });

  describe('Evidence', () => {
    const metadata = {
      storageKey: 'test/evidence.jpg',
      mimeType: 'image/jpeg',
      fileSize: '9007199254740993',
    };

    it('round-trips large file sizes and the relation to its report', async () => {
      const { manager } = queryRunner;
      const { id: reportId } = await manager.save(
        Report,
        await createReportData(),
      );
      const { id } = await manager.save(ReportEvidence, {
        reportId,
        ...metadata,
      });
      const evidence = await manager.findOneOrFail(ReportEvidence, {
        where: { id },
        relations: { report: true },
      });
      const report = await manager.findOneOrFail(Report, {
        where: { id: reportId },
        relations: { evidences: true },
      });

      expect(evidence).toMatchObject({
        ...metadata,
        report: { id: reportId },
        createdAt: expect.any(Date),
      });
      expect(report.evidences).toMatchObject([{ id, reportId }]);
    });

    it('rejects evidence without an existing report', async () => {
      await expect(
        queryRunner.manager.insert(ReportEvidence, {
          ...metadata,
          reportId: randomUUID(),
        }),
      ).rejects.toMatchObject({
        driverError: {
          code: '23503',
          constraint: 'FK_report_evidences_report_id',
        },
      });
    });

    it('rejects negative file sizes', async () => {
      const { manager } = queryRunner;
      const { id: reportId } = await manager.save(
        Report,
        await createReportData(),
      );
      await expect(
        manager.insert(ReportEvidence, {
          ...metadata,
          reportId,
          fileSize: '-1',
        }),
      ).rejects.toMatchObject({
        driverError: {
          code: '23514',
          constraint: 'CK_report_evidences_file_size',
        },
      });
    });

    it('deletes evidence metadata when its report is deleted', async () => {
      const { manager } = queryRunner;
      const { id: reportId } = await manager.save(
        Report,
        await createReportData(),
      );
      await manager.insert(ReportEvidence, { reportId, ...metadata });
      await manager.delete(Report, reportId);

      await expect(manager.countBy(ReportEvidence, { reportId })).resolves.toBe(
        0,
      );
    });
  });

  describe('Incident category seed', () => {
    it('makes all six documented categories available exactly once across runs', async () => {
      const { manager } = queryRunner;
      const repository = manager.getRepository(IncidentCategory);
      const query = {
        where: { name: In(CATEGORY_NAMES) },
        order: { name: 'ASC' },
      } as const;

      await seedIncidentCategories(manager);
      const firstRun = await repository.find(query);
      await seedIncidentCategories(manager);
      const secondRun = await repository.find(query);

      expect(firstRun.map(({ name }) => name)).toEqual(
        [...CATEGORY_NAMES].sort(),
      );
      expect(secondRun).toEqual(firstRun);
    });

    it('preserves a category UUID, inactive state and administrative description', async () => {
      const { manager } = queryRunner;
      await seedIncidentCategories(manager);
      const category = await manager.findOneByOrFail(IncidentCategory, {
        name: 'FLOODING',
      });
      const changes = {
        isActive: false,
        description: 'Administratively reviewed description.',
      };
      await manager.update(IncidentCategory, category.id, changes);

      await seedIncidentCategories(manager);

      await expect(
        manager.findOneByOrFail(IncidentCategory, { name: category.name }),
      ).resolves.toMatchObject({ id: category.id, ...changes });
    });
  });
});
