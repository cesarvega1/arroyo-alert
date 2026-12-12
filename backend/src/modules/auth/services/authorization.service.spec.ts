import { ForbiddenException } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationService } from './authorization.service.js';

import { Role } from '../../roles/entities/role.entity.js';

import { RoleName } from '../../roles/enums/role-name.enum.js';

import { PermissionName } from '../../permissions/enums/permission-name.enum.js';

import type { AuthorizationContext } from '../interfaces/authorization-context.interface.js';

describe('AuthorizationService', () => {
  let service: AuthorizationService;

  const rolesRepository = {
    findOne: vi.fn(),
  };

  const roleId = '550e8400-e29b-41d4-a716-446655440001';

  function createRole(name: string, permissions: readonly string[]) {
    return {
      id: roleId,
      name,
      description: null,
      rolePermissions: permissions.map((permission) => ({
        permission: {
          name: permission,
        },
      })),
    };
  }

  function createContext(
    roleName: RoleName,
    permissions: readonly PermissionName[],
  ): AuthorizationContext {
    return {
      roleId,
      roleName,
      permissions,
    };
  }

  beforeEach(async () => {
    vi.resetAllMocks();

    const module = await Test.createTestingModule({
      providers: [
        AuthorizationService,

        {
          provide: getRepositoryToken(Role),
          useValue: rolesRepository,
        },
      ],
    }).compile();

    service = module.get(AuthorizationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getAuthorizationContext', () => {
    it('should retrieve the role and its permissions', async () => {
      rolesRepository.findOne.mockResolvedValue(
        createRole(RoleName.CITIZEN, [
          PermissionName.USERS_READ_OWN,
          PermissionName.REPORTS_CREATE,
        ]),
      );

      const result = await service.getAuthorizationContext(roleId);

      expect(result).toEqual({
        roleId,
        roleName: RoleName.CITIZEN,
        permissions: [
          PermissionName.USERS_READ_OWN,
          PermissionName.REPORTS_CREATE,
        ],
      });
    });

    it('should query the role using its identifier', async () => {
      rolesRepository.findOne.mockResolvedValue(
        createRole(RoleName.CITIZEN, []),
      );

      await service.getAuthorizationContext(roleId);

      expect(rolesRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: roleId,
        },
        relations: {
          rolePermissions: {
            permission: true,
          },
        },
      });
    });

    it.each(Object.values(RoleName))(
      'should recognize the %s role',
      async (roleName) => {
        rolesRepository.findOne.mockResolvedValue(createRole(roleName, []));

        const result = await service.getAuthorizationContext(roleId);

        expect(result.roleName).toBe(roleName);
      },
    );

    it('should reject nonexistent roles', async () => {
      rolesRepository.findOne.mockResolvedValue(null);

      await expect(
        service.getAuthorizationContext(roleId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('should reject unsupported role names', async () => {
      rolesRepository.findOne.mockResolvedValue(createRole('UNKNOWN_ROLE', []));

      await expect(service.getAuthorizationContext(roleId)).rejects.toThrow(
        'Access denied',
      );
    });

    it('should remove duplicate permissions', async () => {
      rolesRepository.findOne.mockResolvedValue(
        createRole(RoleName.CITIZEN, [
          PermissionName.REPORTS_CREATE,
          PermissionName.REPORTS_CREATE,
          PermissionName.ALERTS_READ,
        ]),
      );

      const result = await service.getAuthorizationContext(roleId);

      expect(result.permissions).toEqual([
        PermissionName.REPORTS_CREATE,
        PermissionName.ALERTS_READ,
      ]);
    });

    it('should ignore unsupported permissions', async () => {
      rolesRepository.findOne.mockResolvedValue(
        createRole(RoleName.CITIZEN, [
          PermissionName.REPORTS_CREATE,
          'unknown.permission',
        ]),
      );

      const result = await service.getAuthorizationContext(roleId);

      expect(result.permissions).toEqual([PermissionName.REPORTS_CREATE]);
    });

    it('should return an empty permission list for roles without permissions', async () => {
      rolesRepository.findOne.mockResolvedValue(
        createRole(RoleName.CITIZEN, []),
      );

      const result = await service.getAuthorizationContext(roleId);

      expect(result.permissions).toEqual([]);
    });

    it('should not automatically grant all permissions to administrators', async () => {
      rolesRepository.findOne.mockResolvedValue(
        createRole(RoleName.ADMIN, [PermissionName.USERS_READ]),
      );

      const result = await service.getAuthorizationContext(roleId);

      expect(result.permissions).toEqual([PermissionName.USERS_READ]);

      expect(result.permissions).not.toContain(
        PermissionName.PERMISSIONS_MANAGE,
      );
    });

    it('should retrieve current permissions on every call', async () => {
      rolesRepository.findOne
        .mockResolvedValueOnce(
          createRole(RoleName.CITIZEN, [PermissionName.REPORTS_CREATE]),
        )
        .mockResolvedValueOnce(createRole(RoleName.CITIZEN, []));

      const first = await service.getAuthorizationContext(roleId);

      const second = await service.getAuthorizationContext(roleId);

      expect(first.permissions).toContain(PermissionName.REPORTS_CREATE);

      expect(second.permissions).toEqual([]);

      expect(rolesRepository.findOne).toHaveBeenCalledTimes(2);
    });

    it('should propagate unexpected database errors', async () => {
      const databaseError = new Error('Database connection failed');

      rolesRepository.findOne.mockRejectedValue(databaseError);

      await expect(service.getAuthorizationContext(roleId)).rejects.toBe(
        databaseError,
      );
    });
  });

  describe('hasAnyRole', () => {
    it('should allow a matching role', () => {
      const context = createContext(RoleName.ADMIN, []);

      expect(service.hasAnyRole(context, [RoleName.ADMIN])).toBe(true);
    });

    it('should allow one of multiple required roles', () => {
      const context = createContext(RoleName.MODERATOR, []);

      expect(
        service.hasAnyRole(context, [RoleName.ADMIN, RoleName.MODERATOR]),
      ).toBe(true);
    });

    it('should reject a non-matching role', () => {
      const context = createContext(RoleName.CITIZEN, []);

      expect(
        service.hasAnyRole(context, [RoleName.ADMIN, RoleName.MODERATOR]),
      ).toBe(false);
    });

    it('should reject an empty required role list', () => {
      const context = createContext(RoleName.ADMIN, []);

      expect(service.hasAnyRole(context, [])).toBe(false);
    });

    it('should not allow administrators to bypass role restrictions', () => {
      const context = createContext(RoleName.ADMIN, []);

      expect(service.hasAnyRole(context, [RoleName.MODERATOR])).toBe(false);
    });
  });

  describe('hasAllPermissions', () => {
    it('should allow a granted permission', () => {
      const context = createContext(RoleName.CITIZEN, [
        PermissionName.REPORTS_CREATE,
      ]);

      expect(
        service.hasAllPermissions(context, [PermissionName.REPORTS_CREATE]),
      ).toBe(true);
    });

    it('should allow access when all required permissions are granted', () => {
      const context = createContext(RoleName.MODERATOR, [
        PermissionName.REPORTS_MODERATE,
        PermissionName.REPORTS_VERIFY,
      ]);

      expect(
        service.hasAllPermissions(context, [
          PermissionName.REPORTS_MODERATE,
          PermissionName.REPORTS_VERIFY,
        ]),
      ).toBe(true);
    });

    it('should deny access when one required permission is missing', () => {
      const context = createContext(RoleName.MODERATOR, [
        PermissionName.REPORTS_MODERATE,
      ]);

      expect(
        service.hasAllPermissions(context, [
          PermissionName.REPORTS_MODERATE,
          PermissionName.REPORTS_VERIFY,
        ]),
      ).toBe(false);
    });

    it('should deny access when no permissions are granted', () => {
      const context = createContext(RoleName.CITIZEN, []);

      expect(
        service.hasAllPermissions(context, [PermissionName.REPORTS_CREATE]),
      ).toBe(false);
    });

    it('should not allow administrators to bypass permission restrictions', () => {
      const context = createContext(RoleName.ADMIN, [
        PermissionName.USERS_READ,
      ]);

      expect(
        service.hasAllPermissions(context, [PermissionName.PERMISSIONS_MANAGE]),
      ).toBe(false);
    });

    it('should handle duplicate required permissions', () => {
      const context = createContext(RoleName.CITIZEN, [
        PermissionName.REPORTS_CREATE,
      ]);

      expect(
        service.hasAllPermissions(context, [
          PermissionName.REPORTS_CREATE,
          PermissionName.REPORTS_CREATE,
        ]),
      ).toBe(true);
    });

    it('should evaluate an empty permission requirement as satisfied', () => {
      const context = createContext(RoleName.CITIZEN, []);

      expect(service.hasAllPermissions(context, [])).toBe(true);
    });

    it('should distinguish global permissions from ownership permissions', () => {
      const context = createContext(RoleName.CITIZEN, [
        PermissionName.USERS_READ_OWN,
      ]);

      expect(
        service.hasAllPermissions(context, [PermissionName.USERS_READ]),
      ).toBe(false);
    });
  });
});
