import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { describe, beforeAll, afterAll, it, expect } from 'vitest';

import { AppModule } from '../src/app.module.js';

import { Role } from '../src/modules/roles/entities/role.entity.js';
import { Permission } from '../src/modules/permissions/entities/permission.entity.js';
import { RolePermission } from '../src/modules/roles/entities/role-permission.entity.js';

import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';
import { PermissionName } from '../src/modules/permissions/enums/permission-name.enum.js';

import { ROLE_PERMISSIONS } from '../src/modules/roles/constants/role-permissions.constant.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Security Seed (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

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

    const rows: {
      database: string;
      username: string;
    }[] = await dataSource.query(
      'SELECT current_database() AS database, current_user AS username',
    );

    if (
      rows[0]?.database !== 'arroyo_alert_test' ||
      rows[0]?.username !== 'arroyo_test'
    ) {
      throw new Error('Unsafe database connection');
    }

    await seedSecurity(dataSource);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function getRolePermissions(roleName: RoleName): Promise<string[]> {
    const role = await dataSource
      .getRepository(Role)
      .findOneByOrFail({ name: roleName });

    const assignments = await dataSource.getRepository(RolePermission).find({
      where: { roleId: role.id },
      relations: { permission: true },
    });

    return assignments.map((assignment) => assignment.permission.name).sort();
  }

  it('should seed all three system roles', async () => {
    const roles = await dataSource.getRepository(Role).find();

    expect(roles.map((role) => role.name)).toEqual(
      expect.arrayContaining(Object.values(RoleName)),
    );
  });

  it('should seed all twenty-four permissions', async () => {
    const permissions = await dataSource.getRepository(Permission).find();

    expect(permissions.map((permission) => permission.name)).toEqual(
      expect.arrayContaining(Object.values(PermissionName)),
    );
  });

  it('should assign all permissions to ADMIN', async () => {
    const permissions = await getRolePermissions(RoleName.ADMIN);

    expect(permissions).toEqual([...ROLE_PERMISSIONS[RoleName.ADMIN]].sort());

    expect(permissions).toHaveLength(24);
  });

  it('should assign the correct permissions to MODERATOR', async () => {
    const permissions = await getRolePermissions(RoleName.MODERATOR);

    expect(permissions).toEqual(
      [...ROLE_PERMISSIONS[RoleName.MODERATOR]].sort(),
    );

    expect(permissions).toHaveLength(14);
  });

  it('should assign the correct permissions to CITIZEN', async () => {
    const permissions = await getRolePermissions(RoleName.CITIZEN);

    expect(permissions).toEqual([...ROLE_PERMISSIONS[RoleName.CITIZEN]].sort());

    expect(permissions).toHaveLength(8);
  });

  it('should not grant administrative permissions to citizens', async () => {
    const permissions = await getRolePermissions(RoleName.CITIZEN);

    expect(permissions).not.toContain(PermissionName.ROLES_ASSIGN);

    expect(permissions).not.toContain(PermissionName.PERMISSIONS_MANAGE);

    expect(permissions).not.toContain(PermissionName.ALERTS_PUBLISH);

    expect(permissions).not.toContain(PermissionName.AUDIT_READ);
  });

  it('should create forty-six system permission assignments', async () => {
    let total = 0;

    for (const roleName of Object.values(RoleName)) {
      const permissions = await getRolePermissions(roleName);

      total += permissions.length;
    }

    expect(total).toBe(46);
  });

  it('should be idempotent and preserve existing UUIDs', async () => {
    const roleRepository = dataSource.getRepository(Role);

    const permissionRepository = dataSource.getRepository(Permission);

    const assignmentRepository = dataSource.getRepository(RolePermission);

    const rolesBefore = await roleRepository.find({
      order: { name: 'ASC' },
    });

    const permissionsBefore = await permissionRepository.find({
      order: { name: 'ASC' },
    });

    const assignmentsBefore = await assignmentRepository.find({
      order: {
        roleId: 'ASC',
        permissionId: 'ASC',
      },
    });

    await seedSecurity(dataSource);
    await seedSecurity(dataSource);

    const rolesAfter = await roleRepository.find({
      order: { name: 'ASC' },
    });

    const permissionsAfter = await permissionRepository.find({
      order: { name: 'ASC' },
    });

    const assignmentsAfter = await assignmentRepository.find({
      order: {
        roleId: 'ASC',
        permissionId: 'ASC',
      },
    });

    expect(rolesAfter).toEqual(rolesBefore);
    expect(permissionsAfter).toEqual(permissionsBefore);
    expect(assignmentsAfter).toEqual(assignmentsBefore);
  });
});
