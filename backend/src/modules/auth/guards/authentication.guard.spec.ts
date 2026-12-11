import { NotFoundException, UnauthorizedException } from '@nestjs/common';

import type { ExecutionContext } from '@nestjs/common';

import { Reflector } from '@nestjs/core';

import { Test } from '@nestjs/testing';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthenticationGuard } from './authentication.guard.js';

import { TokenService } from '../services/token.service.js';

import { UsersService } from '../../users/users.service.js';

import { IS_PUBLIC_KEY } from '../constants/auth-metadata.constant.js';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

describe('AuthenticationGuard', () => {
  let guard: AuthenticationGuard;

  const reflector = {
    getAllAndOverride: vi.fn(),
  };

  const tokenService = {
    verifyAccessToken: vi.fn(),
  };

  const usersService = {
    findById: vi.fn(),
  };

  const mockUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email: 'citizen@example.test',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPayload = {
    sub: mockUser.id,
    tokenType: 'access',
    jti: '550e8400-e29b-41d4-a716-446655440002',
    iss: 'arroyo-alert-api',
    aud: 'arroyo-alert-client',
    iat: 1000,
    exp: 1900,
  };

  const mockHandler = () => undefined;

  class MockController {}

  function createContext(authorization?: unknown) {
    const request = {
      headers: {
        authorization,
      },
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

    reflector.getAllAndOverride.mockReturnValue(undefined);

    tokenService.verifyAccessToken.mockResolvedValue(mockPayload);

    usersService.findById.mockResolvedValue({
      ...mockUser,
    });

    const module = await Test.createTestingModule({
      providers: [
        AuthenticationGuard,

        {
          provide: Reflector,
          useValue: reflector,
        },

        {
          provide: TokenService,
          useValue: tokenService,
        },

        {
          provide: UsersService,
          useValue: usersService,
        },
      ],
    }).compile();

    guard = module.get(AuthenticationGuard);
  });

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  describe('Public routes', () => {
    it('should allow public routes without authentication', async () => {
      reflector.getAllAndOverride.mockReturnValue(true);

      const { context } = createContext();

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('should read public metadata from the handler and controller', async () => {
      reflector.getAllAndOverride.mockReturnValue(true);

      const { context } = createContext();

      await guard.canActivate(context);

      expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
        mockHandler,
        MockController,
      ]);
    });

    it('should not validate tokens on public routes', async () => {
      reflector.getAllAndOverride.mockReturnValue(true);

      const { context } = createContext('Bearer invalid-token');

      await guard.canActivate(context);

      expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();
    });

    it('should not query users on public routes', async () => {
      reflector.getAllAndOverride.mockReturnValue(true);

      const { context } = createContext();

      await guard.canActivate(context);

      expect(usersService.findById).not.toHaveBeenCalled();
    });

    it('should not assign a user on public routes', async () => {
      reflector.getAllAndOverride.mockReturnValue(true);

      const { context, request } = createContext();

      await guard.canActivate(context);

      expect(request.user).toBeUndefined();
    });
  });

  describe('Authorization header', () => {
    it('should protect routes by default', async () => {
      const { context } = createContext();

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should protect routes explicitly marked as non-public', async () => {
      reflector.getAllAndOverride.mockReturnValue(false);

      const { context } = createContext();

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it.each([
      undefined,
      null,
      '',
      'Bearer',
      'Bearer ',
      'Basic credentials',
      'invalid-token',
      'Bearer token extra',
      'Bearer token\t',
      ['Bearer token'],
      123,
    ])(
      'should reject an invalid authorization header: %s',
      async (authorization) => {
        const { context } = createContext(authorization);

        await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
          UnauthorizedException,
        );

        expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();

        expect(usersService.findById).not.toHaveBeenCalled();
      },
    );

    it('should accept a valid Bearer authorization header', async () => {
      const { context } = createContext('Bearer valid-token');

      await expect(guard.canActivate(context)).resolves.toBe(true);

      expect(tokenService.verifyAccessToken).toHaveBeenCalledWith(
        'valid-token',
      );
    });

    it('should accept a case-insensitive Bearer scheme', async () => {
      const { context } = createContext('bearer valid-token');

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('should accept multiple spaces after the Bearer scheme', async () => {
      const { context } = createContext('Bearer   valid-token');

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });
  });

  describe('Token validation', () => {
    it('should reject invalid access tokens', async () => {
      tokenService.verifyAccessToken.mockRejectedValue(
        new UnauthorizedException('Invalid or expired access token'),
      );

      const { context } = createContext('Bearer invalid-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should reject tokens reported as expired by TokenService', async () => {
      tokenService.verifyAccessToken.mockRejectedValue(
        new UnauthorizedException('Invalid or expired access token'),
      );

      const { context } = createContext('Bearer expired-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should not query users when token validation fails', async () => {
      tokenService.verifyAccessToken.mockRejectedValue(
        new UnauthorizedException(),
      );

      const { context } = createContext('Bearer invalid-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(usersService.findById).not.toHaveBeenCalled();
    });

    it('should retrieve the user using the verified token subject', async () => {
      const { context } = createContext('Bearer valid-token');

      await guard.canActivate(context);

      expect(usersService.findById).toHaveBeenCalledWith(mockPayload.sub);
    });
  });

  describe('User validation', () => {
    it('should reject nonexistent users', async () => {
      usersService.findById.mockRejectedValue(
        new NotFoundException('User not found'),
      );

      const { context } = createContext('Bearer valid-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should reject inactive users', async () => {
      usersService.findById.mockResolvedValue({
        ...mockUser,
        isActive: false,
      });

      const { context } = createContext('Bearer valid-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should allow authenticated active users', async () => {
      const { context } = createContext('Bearer valid-token');

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('should propagate unexpected database errors', async () => {
      const databaseError = new Error('Database connection failed');

      usersService.findById.mockRejectedValue(databaseError);

      const { context } = createContext('Bearer valid-token');

      await expect(guard.canActivate(context)).rejects.toBe(databaseError);
    });

    it('should not assign inactive users to the request', async () => {
      usersService.findById.mockResolvedValue({
        ...mockUser,
        isActive: false,
      });

      const { context, request } = createContext('Bearer valid-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(request.user).toBeUndefined();
    });
  });

  describe('Authenticated request', () => {
    it('should assign the authenticated user to the request', async () => {
      const { context, request } = createContext('Bearer valid-token');

      await guard.canActivate(context);

      expect(request.user).toEqual({
        id: mockUser.id,
        roleId: mockUser.roleId,
        fullName: mockUser.fullName,
        email: mockUser.email,
        isActive: true,
      });
    });

    it('should not expose sensitive user properties', async () => {
      usersService.findById.mockResolvedValue({
        ...mockUser,
        passwordHash: 'test-only-hash',
        refreshTokens: [],
      });

      const { context, request } = createContext('Bearer valid-token');

      await guard.canActivate(context);

      expect(request.user).not.toHaveProperty('passwordHash');

      expect(request.user).not.toHaveProperty('refreshTokens');
    });

    it('should use the current role from the database', async () => {
      const updatedRoleId = '550e8400-e29b-41d4-a716-446655440003';

      usersService.findById.mockResolvedValue({
        ...mockUser,
        roleId: updatedRoleId,
      });

      const { context, request } = createContext('Bearer valid-token');

      await guard.canActivate(context);

      expect(request.user?.roleId).toBe(updatedRoleId);
    });

    it('should not assign a user when token validation fails', async () => {
      tokenService.verifyAccessToken.mockRejectedValue(
        new UnauthorizedException(),
      );

      const { context, request } = createContext('Bearer invalid-token');

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(request.user).toBeUndefined();
    });
  });
});
