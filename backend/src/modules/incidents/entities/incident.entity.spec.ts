import 'reflect-metadata';
import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { IncidentCategory } from '../../incident-categories/entities/incident-category.entity.js';
import { Report } from '../../reports/entities/report.entity.js';
import { IncidentSeverity } from '../enums/incident-severity.enum.js';
import { IncidentStatus } from '../enums/incident-status.enum.js';
import { Incident } from './incident.entity.js';

describe('Incident metadata', () => {
  const metadata = getMetadataArgsStorage();
  const columns = metadata.columns.filter(({ target }) => target === Incident);
  const column = (name: keyof Incident) =>
    columns.find(({ propertyName }) => propertyName === name);

  it('maps the incident table and generated UUID', () => {
    expect(metadata.tables.find((item) => item.target === Incident)?.name).toBe(
      'incidents',
    );
    expect(columns).toHaveLength(10);
    expect(column('id')?.options).toMatchObject({
      type: 'uuid',
      primary: true,
    });
    expect(metadata.generations).toContainEqual({
      target: Incident,
      propertyName: 'id',
      strategy: 'uuid',
    });
  });

  it.each([
    ['categoryId', 'category_id', 'uuid', 'regular'],
    ['title', undefined, 'varchar', 'regular'],
    ['description', undefined, 'text', 'regular'],
    ['severity', undefined, 'varchar', 'regular'],
    ['status', undefined, 'varchar', 'regular'],
    ['location', undefined, 'geography', 'regular'],
    ['createdAt', 'created_at', 'timestamptz', 'createDate'],
    ['updatedAt', 'updated_at', 'timestamptz', 'updateDate'],
  ] as const)('requires %s', (property, name, type, mode) => {
    const entry = column(property);
    expect(entry?.mode).toBe(mode);
    expect(entry?.options.name).toBe(name);
    expect(entry?.options.type).toBe(type);
    expect(entry?.options.nullable).not.toBe(true);
  });

  it('requires severity and starts open without a resolution date', () => {
    expect(Object.values(IncidentSeverity)).toEqual([
      'LOW',
      'MEDIUM',
      'HIGH',
      'CRITICAL',
    ]);
    expect(Object.values(IncidentStatus)).toEqual([
      'OPEN',
      'ACTIVE',
      'RESOLVED',
      'CLOSED',
    ]);
    expect(column('severity')?.options.default).toBeUndefined();
    expect(column('status')?.options.default).toBe('OPEN');
    expect(column('resolvedAt')?.options).toMatchObject({
      name: 'resolved_at',
      type: 'timestamptz',
      nullable: true,
    });
    expect(
      metadata.checks
        .filter((item) => item.target === Incident)
        .map((item) => item.name)
        .sort((a, b) => (a ?? '').localeCompare(b ?? '')),
    ).toEqual(['CK_incidents_severity', 'CK_incidents_status']);
  });

  it('indexes WGS 84 points and lookup fields', () => {
    expect(column('location')?.options).toMatchObject({
      spatialFeatureType: 'Point',
      srid: 4326,
    });
    for (const [target, name, property] of [
      [Incident, 'IDX_incidents_location', 'location'],
      [Incident, 'IDX_incidents_category_id', 'categoryId'],
      [Incident, 'IDX_incidents_status', 'status'],
      [Incident, 'IDX_incidents_created_at', 'createdAt'],
      [Report, 'IDX_reports_incident_id', 'incidentId'],
    ] as const) {
      const index = metadata.indices.find((item) => item.name === name);
      expect(index).toMatchObject({ target, columns: [property] });
      expect(Boolean(index?.spatial)).toBe(property === 'location');
    }
  });

  it('allows reports without an incident', () => {
    expect(
      metadata.columns.find(
        (item) => item.target === Report && item.propertyName === 'incidentId',
      )?.options,
    ).toMatchObject({ name: 'incident_id', type: 'uuid', nullable: true });
  });

  it.each([
    [
      Incident,
      'category',
      IncidentCategory,
      'incidents',
      'category_id',
      'FK_incidents_category_id',
      false,
    ],
    [
      Report,
      'incident',
      Incident,
      'reports',
      'incident_id',
      'FK_reports_incident_id',
      true,
    ],
  ] as const)(
    'maps %s.%s in both directions',
    (
      child,
      property,
      parent,
      inverse,
      name,
      foreignKeyConstraintName,
      nullable,
    ) => {
      expect(
        metadata.relations.find(
          (item) => item.target === child && item.propertyName === property,
        ),
      ).toMatchObject({
        relationType: 'many-to-one',
        options: { nullable, onDelete: 'RESTRICT' },
      });
      expect(
        metadata.joinColumns.find(
          (item) => item.target === child && item.propertyName === property,
        ),
      ).toMatchObject({ name, foreignKeyConstraintName });
      expect(
        metadata.relations.find(
          (item) => item.target === parent && item.propertyName === inverse,
        )?.relationType,
      ).toBe('one-to-many');
    },
  );
});
