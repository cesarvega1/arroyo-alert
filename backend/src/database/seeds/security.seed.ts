import type { DataSource } from 'typeorm';

import { Role } from '../../modules/roles/entities/role.entity.js';
import { Permission } from '../../modules/permissions/entities/permission.entity.js';
import { RolePermission } from '../../modules/roles/entities/role-permission.entity.js';

import { RoleName } from '../../modules/roles/enums/role-name.enum.js';
import { PermissionName } from '../../modules/permissions/enums/permission-name.enum.js';

import {
  ROLE_DESCRIPTIONS,
  PERMISSION_DESCRIPTIONS,
  ROLE_PERMISSIONS,
} from '../../modules/roles/constants/role-permissions.constant.js';

export async function seedSecurity(dataSource: DataSource): Promise<void> {
  await dataSource.transaction(async (manager) => {
    const roleRepository = manager.getRepository(Role);

    const permissionRepository = manager.getRepository(Permission);

    const rolePermissionRepository = manager.getRepository(RolePermission);

    // Seed roles
    await roleRepository.upsert(
      Object.values(RoleName).map((name) => ({
        name,
        description: ROLE_DESCRIPTIONS[name],
      })),
      ['name'],
    );

    // Seed permissions
    await permissionRepository.upsert(
      Object.values(PermissionName).map((name) => ({
        name,
        description: PERMISSION_DESCRIPTIONS[name],
      })),
      ['name'],
    );

    // Load persisted roles and permissions
    const roles = await roleRepository.find();
    const permissions = await permissionRepository.find();

    const roleMap = new Map(roles.map((role) => [role.name, role.id]));

    const permissionMap = new Map(
      permissions.map((permission) => [permission.name, permission.id]),
    );

    // Seed role permission assignments
    for (const roleName of Object.values(RoleName)) {
      const roleId = roleMap.get(roleName);

      if (!roleId) {
        throw new Error(`Role not found: ${roleName}`);
      }

      const assignments = ROLE_PERMISSIONS[roleName].map((permissionName) => {
        const permissionId = permissionMap.get(permissionName);

        if (!permissionId) {
          throw new Error(`Permission not found: ${permissionName}`);
        }

        return {
          roleId,
          permissionId,
        };
      });

      await rolePermissionRepository
        .createQueryBuilder()
        .insert()
        .into(RolePermission)
        .values(assignments)
        .orIgnore()
        .execute();
    }
  });
}
