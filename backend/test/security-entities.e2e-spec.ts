import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { describe, beforeAll, afterAll, it, expect } from 'vitest';

import { AppModule } from '../src/app.module.js';

import { Role } from '../src/modules/roles/entities/role.entity.js';
import { Permission } from '../src/modules/permissions/entities/permission.entity.js';
import { RolePermission } from '../src/modules/roles/entities/role-permission.entity.js';
import { User } from '../src/modules/users/entities/user.entity.js';
import { RefreshToken } from '../src/modules/auth/entities/refresh-token.entity.js';

describe('Security Entities (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();

    await app.init();

    dataSource = app.get(DataSource);

    const rows: {
      database: string;
      username: string;
    }[] = await dataSource.query(
      'SELECT current_database() AS database, current_user AS username',
    );

    if (
      process.env.NODE_ENV !== 'test' ||
      rows[0]?.database !== 'arroyo_alert_test' ||
      rows[0]?.username !== 'arroyo_test'
    ) {
      await app.close();

      throw new Error('Unsafe testing database connection');
    }
  });

  afterAll(async () => {
    if (app && dataSource?.isInitialized) {
      await app.close();
    }
  });

  describe('Entity registration', () => {
    it('should register all security entities', () => {
      const entities = [Role, Permission, RolePermission, User, RefreshToken];

      for (const entity of entities) {
        expect(dataSource.hasMetadata(entity)).toBe(true);
      }
    });

    it('should use the correct table names', () => {
      expect(dataSource.getMetadata(Role).tableName).toBe('roles');

      expect(dataSource.getMetadata(Permission).tableName).toBe('permissions');

      expect(dataSource.getMetadata(RolePermission).tableName).toBe(
        'role_permissions',
      );

      expect(dataSource.getMetadata(User).tableName).toBe('users');

      expect(dataSource.getMetadata(RefreshToken).tableName).toBe(
        'refresh_tokens',
      );
    });
  });

  describe('Primary keys', () => {
    it('should use UUID primary keys', () => {
      const entities = [Role, Permission, User, RefreshToken];

      for (const entity of entities) {
        const metadata = dataSource.getMetadata(entity);

        expect(metadata.primaryColumns).toHaveLength(1);

        expect(metadata.primaryColumns[0]?.type).toBe('uuid');

        expect(metadata.primaryColumns[0]?.generationStrategy).toBe('uuid');
      }
    });

    it('should use a composite primary key for role permissions', () => {
      const metadata = dataSource.getMetadata(RolePermission);

      const primaryColumns = metadata.primaryColumns.map(
        (column) => column.databaseName,
      );

      expect(primaryColumns).toHaveLength(2);

      expect(primaryColumns).toEqual(
        expect.arrayContaining(['role_id', 'permission_id']),
      );
    });
  });

  describe('Unique constraints', () => {
    it('should enforce unique role names', () => {
      const metadata = dataSource.getMetadata(Role);

      expect(
        metadata.uniques.some((unique) =>
          unique.columns.some((column) => column.propertyName === 'name'),
        ),
      ).toBe(true);
    });

    it('should enforce unique permission names', () => {
      const metadata = dataSource.getMetadata(Permission);

      expect(
        metadata.uniques.some((unique) =>
          unique.columns.some((column) => column.propertyName === 'name'),
        ),
      ).toBe(true);
    });

    it('should enforce unique user emails', () => {
      const metadata = dataSource.getMetadata(User);

      expect(
        metadata.uniques.some((unique) =>
          unique.columns.some((column) => column.propertyName === 'email'),
        ),
      ).toBe(true);
    });
  });

  describe('Sensitive fields', () => {
    it('should exclude password hashes from default queries', () => {
      const metadata = dataSource.getMetadata(User);

      const passwordHash = metadata.findColumnWithPropertyName('passwordHash');

      expect(passwordHash).toBeDefined();
      expect(passwordHash?.isSelect).toBe(false);
      expect(passwordHash?.databaseName).toBe('password_hash');
    });

    it('should exclude refresh token hashes from default queries', () => {
      const metadata = dataSource.getMetadata(RefreshToken);

      const tokenHash = metadata.findColumnWithPropertyName('tokenHash');

      expect(tokenHash).toBeDefined();
      expect(tokenHash?.isSelect).toBe(false);
      expect(tokenHash?.databaseName).toBe('token_hash');
    });
  });

  describe('Entity relationships', () => {
    it('should associate users with roles', () => {
      const metadata = dataSource.getMetadata(User);

      const relation = metadata.relations.find(
        (item) => item.propertyName === 'role',
      );

      expect(relation?.relationType).toBe('many-to-one');
      expect(relation?.inverseEntityMetadata.target).toBe(Role);
      expect(relation?.isNullable).toBe(false);
      expect(relation?.onDelete).toBe('RESTRICT');
      expect(relation?.joinColumns[0]?.databaseName).toBe('role_id');
    });

    it('should associate refresh tokens with users', () => {
      const metadata = dataSource.getMetadata(RefreshToken);

      const relation = metadata.relations.find(
        (item) => item.propertyName === 'user',
      );

      expect(relation?.relationType).toBe('many-to-one');
      expect(relation?.inverseEntityMetadata.target).toBe(User);
      expect(relation?.onDelete).toBe('CASCADE');
      expect(relation?.joinColumns[0]?.databaseName).toBe('user_id');
    });

    it('should associate role permissions with roles', () => {
      const metadata = dataSource.getMetadata(RolePermission);

      const relation = metadata.relations.find(
        (item) => item.propertyName === 'role',
      );

      expect(relation?.relationType).toBe('many-to-one');
      expect(relation?.inverseEntityMetadata.target).toBe(Role);
      expect(relation?.onDelete).toBe('CASCADE');
    });

    it('should associate role permissions with permissions', () => {
      const metadata = dataSource.getMetadata(RolePermission);

      const relation = metadata.relations.find(
        (item) => item.propertyName === 'permission',
      );

      expect(relation?.relationType).toBe('many-to-one');
      expect(relation?.inverseEntityMetadata.target).toBe(Permission);
      expect(relation?.onDelete).toBe('CASCADE');
    });
  });

  describe('Column configuration', () => {
    it('should activate users by default', () => {
      const metadata = dataSource.getMetadata(User);

      const column = metadata.findColumnWithPropertyName('isActive');

      expect(column?.default).toBe(true);
    });

    it('should allow refresh tokens without a revocation date', () => {
      const metadata = dataSource.getMetadata(RefreshToken);

      const column = metadata.findColumnWithPropertyName('revokedAt');

      expect(column?.isNullable).toBe(true);
    });

    it('should use timezone-aware user timestamps', () => {
      const metadata = dataSource.getMetadata(User);

      expect(metadata.findColumnWithPropertyName('createdAt')?.type).toBe(
        'timestamptz',
      );

      expect(metadata.findColumnWithPropertyName('updatedAt')?.type).toBe(
        'timestamptz',
      );
    });

    it('should index refresh tokens by user', () => {
      const metadata = dataSource.getMetadata(RefreshToken);

      const hasUserIndex = metadata.indices.some((index) =>
        index.columns.some((column) => column.propertyName === 'userId'),
      );

      expect(hasUserIndex).toBe(true);
    });
  });
});
