import { Injectable, ForbiddenException } from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import { Repository } from 'typeorm';

import { Role } from '../../roles/entities/role.entity.js';

import { RoleName } from '../../roles/enums/role-name.enum.js';

import { PermissionName } from '../../permissions/enums/permission-name.enum.js';

import type { AuthorizationContext } from '../interfaces/authorization-context.interface.js';

@Injectable()
export class AuthorizationService {
  constructor(
    @InjectRepository(Role)
    private readonly rolesRepository: Repository<Role>,
  ) {}

  async getAuthorizationContext(roleId: string): Promise<AuthorizationContext> {
    const role = await this.rolesRepository.findOne({
      where: {
        id: roleId,
      },
      relations: {
        rolePermissions: {
          permission: true,
        },
      },
    });

    if (!role || !this.isRoleName(role.name)) {
      throw new ForbiddenException('Access denied');
    }

    const permissions = role.rolePermissions
      .map((rolePermission) => rolePermission.permission.name)
      .filter((permission): permission is PermissionName =>
        this.isPermissionName(permission),
      );

    return {
      roleId: role.id,

      roleName: role.name,

      permissions: [...new Set(permissions)],
    };
  }

  hasAnyRole(
    context: AuthorizationContext,
    requiredRoles: readonly RoleName[],
  ): boolean {
    return requiredRoles.some((role) => role === context.roleName);
  }

  hasAllPermissions(
    context: AuthorizationContext,
    requiredPermissions: readonly PermissionName[],
  ): boolean {
    const grantedPermissions = new Set(context.permissions);

    return requiredPermissions.every((permission) =>
      grantedPermissions.has(permission),
    );
  }

  private isRoleName(value: string): value is RoleName {
    return Object.values(RoleName).some((role) => role === value);
  }

  private isPermissionName(value: string): value is PermissionName {
    return Object.values(PermissionName).some(
      (permission) => permission === value,
    );
  }
}
