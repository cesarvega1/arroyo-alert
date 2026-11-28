import { describe, it, expect } from 'vitest';

import { RoleName } from '../../modules/roles/enums/role-name.enum.js';
import { PermissionName } from '../../modules/permissions/enums/permission-name.enum.js';

import {
  ROLE_DESCRIPTIONS,
  PERMISSION_DESCRIPTIONS,
  ROLE_PERMISSIONS,
} from '../../modules/roles/constants/role-permissions.constant.js';

describe('Security Seed Configuration', () => {
  it('should define three system roles', () => {
    expect(Object.values(RoleName)).toHaveLength(3);
  });

  it('should define twenty-four permissions', () => {
    expect(Object.values(PermissionName)).toHaveLength(24);
  });

  it('should provide descriptions for all roles', () => {
    for (const role of Object.values(RoleName)) {
      expect(ROLE_DESCRIPTIONS[role]).toBeTruthy();
    }
  });

  it('should provide descriptions for all permissions', () => {
    for (const permission of Object.values(PermissionName)) {
      expect(PERMISSION_DESCRIPTIONS[permission]).toBeTruthy();
    }
  });

  it('should grant all permissions to ADMIN', () => {
    expect(ROLE_PERMISSIONS[RoleName.ADMIN]).toHaveLength(24);

    expect(ROLE_PERMISSIONS[RoleName.ADMIN]).toEqual(
      expect.arrayContaining(Object.values(PermissionName)),
    );
  });

  it('should grant fourteen permissions to MODERATOR', () => {
    expect(ROLE_PERMISSIONS[RoleName.MODERATOR]).toHaveLength(14);
  });

  it('should grant eight permissions to CITIZEN', () => {
    expect(ROLE_PERMISSIONS[RoleName.CITIZEN]).toHaveLength(8);
  });

  it('should not grant administrative permissions to citizens', () => {
    const permissions = ROLE_PERMISSIONS[RoleName.CITIZEN];

    expect(permissions).not.toContain(PermissionName.ROLES_ASSIGN);

    expect(permissions).not.toContain(PermissionName.PERMISSIONS_MANAGE);

    expect(permissions).not.toContain(PermissionName.USERS_MANAGE_STATUS);

    expect(permissions).not.toContain(PermissionName.ALERTS_PUBLISH);
  });

  it('should not allow moderators to assign roles', () => {
    expect(ROLE_PERMISSIONS[RoleName.MODERATOR]).not.toContain(
      PermissionName.ROLES_ASSIGN,
    );
  });

  it('should not contain duplicate permission assignments', () => {
    for (const role of Object.values(RoleName)) {
      const permissions = ROLE_PERMISSIONS[role];

      expect(new Set(permissions).size).toBe(permissions.length);
    }
  });
});
