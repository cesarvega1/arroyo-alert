import { ForbiddenException, UnauthorizedException } from '@nestjs/common';

import type { ExecutionContext } from '@nestjs/common';

import { Reflector } from '@nestjs/core';

import { Test } from '@nestjs/testing';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RolesGuard } from './roles.guard.js';

import { AuthorizationService } from '../services/authorization.service.js';

import { ROLES_KEY } from '../constants/auth-metadata.constant.js';

import { RoleName } from '../../roles/enums/role-name.enum.js';

import { PermissionName } from '../../permissions/enums/permission-name.enum.js';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';

import type { AuthorizationContext } from '../interfaces/authorization-context.interface.js';

describe('RolesGuard', () => {
  let guard: RolesGuard;

  const reflector = {
    getAllAndOverride: vi.fn(),
  };

  const authorizationService = {
    getAuthorizationContext: vi.fn(),
    hasAnyRole: vi.fn(),
  };

  const mockUser: AuthenticatedUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email: 'citizen@example.test',
    isActive: true,
  };

  const mockAuthorization: AuthorizationContext = {
    roleId: mockUser.roleId,
    roleName: RoleName.CITIZEN,
    permissions: [PermissionName.USERS_READ_OWN, PermissionName.REPORTS_CREATE],
  };

  const mockHandler = () => undefined;

  class MockController {}

  function createContext(
    user?: AuthenticatedUser,
    authorization?: AuthorizationContext,
  ) {
    const request = {
      user,
      authorization,
    } as AuthenticatedRequest;

    const context = {
      getHandler: () => mockHandler,

      getClass: () => MockController,

      switchToHttp: vi.fn().mockReturnValue({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    return {
      context,
      request,
    };
  }

  beforeEach(async () => {
    vi.resetAllMocks();

    reflector.getAllAndOverride.mockReturnValue([RoleName.CITIZEN]);

    authorizationService.getAuthorizationContext.mockResolvedValue(
      mockAuthorization,
    );

    authorizationService.hasAnyRole.mockReturnValue(true);

    const module = await Test.createTestingModule({
      providers: [
        RolesGuard,

        {
          provide: Reflector,
          useValue: reflector,
        },

        {
          provide: AuthorizationService,
          useValue: authorizationService,
        },
      ],
    }).compile();

    guard = module.get(RolesGuard);
  });

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  describe('Role metadata', () => {
    it('should allow routes without role requirements', async () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      const { context } = createContext();

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('should read metadata from the handler and controller', async () => {
      const { context } = createContext(mockUser);

      await guard.canActivate(context);

      expect(reflector.getAllAndOverride).toHaveBeenCalledWith(ROLES_KEY, [
        mockHandler,
        MockController,
      ]);
    });

    it('should not query authorization for unrestricted routes', async () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      const { context } = createContext(mockUser);

      await guard.canActivate(context);

      expect(
        authorizationService.getAuthorizationContext,
      ).not.toHaveBeenCalled();

      expect(authorizationService.hasAnyRole).not.toHaveBeenCalled();
    });
  });

  describe('Authentication requirements', () => {
    it('should reject unauthenticated requests', async () => {
      const { context } = createContext();

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should return the expected authentication error message', async () => {
      const { context } = createContext();

      await expect(guard.canActivate(context)).rejects.toThrow(
        'Authentication required',
      );
    });

    it('should not query roles for unauthenticated requests', async () => {
      const { context } = createContext();

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(
        authorizationService.getAuthorizationContext,
      ).not.toHaveBeenCalled();
    });
  });

  describe('Role authorization', () => {
    it('should allow users with the required role', async () => {
      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('should reject users without the required role', async () => {
      reflector.getAllAndOverride.mockReturnValue([RoleName.ADMIN]);

      authorizationService.hasAnyRole.mockReturnValue(false);

      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('should return the expected forbidden error message', async () => {
      authorizationService.hasAnyRole.mockReturnValue(false);

      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toThrow('Access denied');
    });

    it('should pass multiple required roles to the authorization service', async () => {
      const requiredRoles = [RoleName.ADMIN, RoleName.CITIZEN];

      reflector.getAllAndOverride.mockReturnValue(requiredRoles);

      const { context } = createContext(mockUser);

      await guard.canActivate(context);

      expect(authorizationService.hasAnyRole).toHaveBeenCalledWith(
        mockAuthorization,
        requiredRoles,
      );
    });

    it('should reject empty role requirements when authorization fails', async () => {
      reflector.getAllAndOverride.mockReturnValue([]);

      authorizationService.hasAnyRole.mockReturnValue(false);

      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('should not bypass authorization for administrators', async () => {
      const adminAuthorization: AuthorizationContext = {
        ...mockAuthorization,
        roleName: RoleName.ADMIN,
      };

      reflector.getAllAndOverride.mockReturnValue([RoleName.MODERATOR]);

      authorizationService.getAuthorizationContext.mockResolvedValue(
        adminAuthorization,
      );

      authorizationService.hasAnyRole.mockReturnValue(false);

      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      expect(authorizationService.hasAnyRole).toHaveBeenCalledWith(
        adminAuthorization,
        [RoleName.MODERATOR],
      );
    });
  });

  describe('Authorization context', () => {
    it('should retrieve authorization using the authenticated role identifier', async () => {
      const { context } = createContext(mockUser);

      await guard.canActivate(context);

      expect(authorizationService.getAuthorizationContext).toHaveBeenCalledWith(
        mockUser.roleId,
      );
    });

    it('should store the authorization context in the request', async () => {
      const { context, request } = createContext(mockUser);

      await guard.canActivate(context);

      expect(request.authorization).toBe(mockAuthorization);
    });

    it('should reuse an existing authorization context', async () => {
      const { context } = createContext(mockUser, mockAuthorization);

      await expect(guard.canActivate(context)).resolves.toBe(true);

      expect(
        authorizationService.getAuthorizationContext,
      ).not.toHaveBeenCalled();
    });

    it('should query authorization only once per request', async () => {
      const { context } = createContext(mockUser);

      await guard.canActivate(context);

      await guard.canActivate(context);

      expect(
        authorizationService.getAuthorizationContext,
      ).toHaveBeenCalledTimes(1);
    });

    it('should evaluate the cached authorization context', async () => {
      const { context } = createContext(mockUser, mockAuthorization);

      await guard.canActivate(context);

      expect(authorizationService.hasAnyRole).toHaveBeenCalledWith(
        mockAuthorization,
        [RoleName.CITIZEN],
      );
    });

    it('should not share authorization contexts between requests', async () => {
      const first = createContext(mockUser);

      const second = createContext(mockUser);

      await guard.canActivate(first.context);

      await guard.canActivate(second.context);

      expect(
        authorizationService.getAuthorizationContext,
      ).toHaveBeenCalledTimes(2);
    });
  });

  describe('Error handling', () => {
    it('should propagate forbidden authorization errors', async () => {
      authorizationService.getAuthorizationContext.mockRejectedValue(
        new ForbiddenException('Access denied'),
      );

      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('should propagate unexpected database errors', async () => {
      const databaseError = new Error('Database connection failed');

      authorizationService.getAuthorizationContext.mockRejectedValue(
        databaseError,
      );

      const { context } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toBe(databaseError);
    });

    it('should not assign authorization when context retrieval fails', async () => {
      authorizationService.getAuthorizationContext.mockRejectedValue(
        new ForbiddenException('Access denied'),
      );

      const { context, request } = createContext(mockUser);

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      expect(request.authorization).toBeUndefined();

      expect(authorizationService.hasAnyRole).not.toHaveBeenCalled();
    });
  });
});
