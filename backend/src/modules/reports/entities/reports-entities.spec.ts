import 'reflect-metadata';

import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { IncidentCategory } from '../../incident-categories/entities/incident-category.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { ReportSeverity } from '../enums/report-severity.enum.js';
import { ReportVerificationStatus } from '../enums/report-verification-status.enum.js';
import { ReportEvidence } from './report-evidence.entity.js';
import { Report } from './report.entity.js';

describe('Report and evidence entity metadata', () => {
  const metadata = getMetadataArgsStorage();

  describe.each([
    [Report, 'reports', 10],
    [ReportEvidence, 'report_evidences', 6],
  ] as const)('%s', (entity, table, columnCount) => {
    it('maps to the expected table with a UUID primary key', () => {
      expect(
        metadata.tables.find(({ target }) => target === entity)?.name,
      ).toBe(table);
      const columns = metadata.columns.filter(
        ({ target }) => target === entity,
      );
      expect(columns).toHaveLength(columnCount);
      expect(
        columns.find(({ propertyName }) => propertyName === 'id')?.options,
      ).toMatchObject({ type: 'uuid', primary: true });
      expect(metadata.generations).toContainEqual({
        target: entity,
        propertyName: 'id',
        strategy: 'uuid',
      });
    });
  });

  it.each([
    [Report, 'userId', 'user_id', 'uuid', 'regular'],
    [Report, 'categoryId', 'category_id', 'uuid', 'regular'],
    [Report, 'description', undefined, 'text', 'regular'],
    [Report, 'createdAt', 'created_at', 'timestamptz', 'createDate'],
    [Report, 'updatedAt', 'updated_at', 'timestamptz', 'updateDate'],
    [ReportEvidence, 'reportId', 'report_id', 'uuid', 'regular'],
    [ReportEvidence, 'storageKey', 'storage_key', 'varchar', 'regular'],
    [ReportEvidence, 'mimeType', 'mime_type', 'varchar', 'regular'],
    [ReportEvidence, 'fileSize', 'file_size', 'bigint', 'regular'],
    [ReportEvidence, 'createdAt', 'created_at', 'timestamptz', 'createDate'],
  ] as const)(
    'maps required column %s.%s',
    (entity, property, name, type, mode) => {
      const column = metadata.columns.find(
        ({ target, propertyName }) =>
          target === entity && propertyName === property,
      );
      expect(column?.mode).toBe(mode);
      expect(column?.options.name).toBe(name);
      expect(column?.options.type).toBe(type);
      expect(column?.options.nullable).not.toBe(true);
    },
  );

  it('uses indexed WGS 84 geography points', () => {
    const location = metadata.columns.find(
      ({ target, propertyName }) =>
        target === Report && propertyName === 'location',
    );
    expect(location?.options).toMatchObject({
      type: 'geography',
      spatialFeatureType: 'Point',
      srid: 4326,
    });
    expect(location?.options.nullable).not.toBe(true);
    expect(
      metadata.indices.find(({ name }) => name === 'IDX_reports_location'),
    ).toMatchObject({ target: Report, columns: ['location'], spatial: true });
  });

  it('defaults verification to PENDING and leaves severity unassessed', () => {
    const columns = metadata.columns.filter(({ target }) => target === Report);
    const status = columns.find(
      ({ propertyName }) => propertyName === 'verificationStatus',
    );
    const severity = columns.find(
      ({ propertyName }) => propertyName === 'severity',
    );

    expect(status?.options).toMatchObject({
      name: 'verification_status',
      type: 'varchar',
      default: ReportVerificationStatus.PENDING,
    });
    expect(status?.options.nullable).not.toBe(true);
    expect(severity?.options).toMatchObject({
      type: 'varchar',
      nullable: true,
    });
    expect(severity?.options.default).toBeUndefined();
    expect(Object.values(ReportVerificationStatus)).toEqual([
      'PENDING',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
    ]);
    expect(Object.values(ReportSeverity)).toEqual([
      'LOW',
      'MEDIUM',
      'HIGH',
      'CRITICAL',
    ]);
  });

  it.each([
    [Report, 'user', 'user_id', 'RESTRICT', User, 'reports'],
    [
      Report,
      'category',
      'category_id',
      'RESTRICT',
      IncidentCategory,
      'reports',
    ],
    [ReportEvidence, 'report', 'report_id', 'CASCADE', Report, 'evidences'],
  ] as const)(
    'maps %s.%s in both directions',
    (child, property, column, onDelete, parent, inverse) => {
      expect(
        metadata.relations.find(
          ({ target, propertyName }) =>
            target === child && propertyName === property,
        ),
      ).toMatchObject({
        relationType: 'many-to-one',
        options: { nullable: false, onDelete },
      });
      expect(
        metadata.joinColumns.find(
          ({ target, propertyName }) =>
            target === child && propertyName === property,
        )?.name,
      ).toBe(column);
      expect(
        metadata.relations.find(
          ({ target, propertyName }) =>
            target === parent && propertyName === inverse,
        )?.relationType,
      ).toBe('one-to-many');
    },
  );
});
