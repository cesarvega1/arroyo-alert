import 'reflect-metadata';

import { describe, expect, it } from 'vitest';
import { getMetadataArgsStorage } from 'typeorm';

import { IncidentCategory } from './incident-category.entity.js';

describe('IncidentCategory entity', () => {
  const metadata = getMetadataArgsStorage();

  const columns = metadata.columns.filter(
    (column) => column.target === IncidentCategory,
  );

  const findColumn = (propertyName: string) =>
    columns.find((column) => column.propertyName === propertyName);

  it('should be defined', () => {
    expect(IncidentCategory).toBeDefined();
  });

  it('should map to the incident_categories table', () => {
    const table = metadata.tables.find(
      (item) => item.target === IncidentCategory,
    );

    expect(table?.name).toBe('incident_categories');
  });

  it('should define exactly four columns', () => {
    expect(columns).toHaveLength(4);
  });

  describe('id column', () => {
    it('should be a primary key', () => {
      expect(findColumn('id')?.options.primary).toBe(true);
    });

    it('should use the UUID column type', () => {
      expect(findColumn('id')?.options.type).toBe('uuid');
    });

    it('should use UUID generation strategy', () => {
      const generation = metadata.generations.find(
        (item) =>
          item.target === IncidentCategory && item.propertyName === 'id',
      );

      expect(generation?.strategy).toBe('uuid');
    });
  });

  describe('name column', () => {
    it('should use the varchar column type', () => {
      expect(findColumn('name')?.options.type).toBe('varchar');
    });

    it('should have a maximum length of 100 characters', () => {
      expect(findColumn('name')?.options.length).toBe(100);
    });

    it('should enforce unique category names', () => {
      expect(findColumn('name')?.options.unique).toBe(true);
    });

    it('should not allow null values', () => {
      expect(findColumn('name')).toBeDefined();
      expect(findColumn('name')?.options.nullable).not.toBe(true);
    });
  });

  describe('description column', () => {
    it('should use the text column type', () => {
      expect(findColumn('description')?.options.type).toBe('text');
    });

    it('should allow null values', () => {
      expect(findColumn('description')?.options.nullable).toBe(true);
    });
  });

  describe('isActive column', () => {
    it('should map to the is_active database column', () => {
      expect(findColumn('isActive')?.options.name).toBe('is_active');
    });

    it('should use the boolean column type', () => {
      expect(findColumn('isActive')?.options.type).toBe('boolean');
    });

    it('should default to true', () => {
      expect(findColumn('isActive')?.options.default).toBe(true);
    });

    it('should not allow null values', () => {
      expect(findColumn('isActive')).toBeDefined();
      expect(findColumn('isActive')?.options.nullable).not.toBe(true);
    });
  });
});
