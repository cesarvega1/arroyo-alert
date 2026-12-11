import {
  ForbiddenException,
  UnauthorizedException,
  InternalServerErrorException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import { Test } from '@nestjs/testing';

import type { TestingModule } from '@nestjs/testing';

import { ThrottlerGuard } from '@nestjs/throttler';

import type { Request, Response } from 'express';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AuthController } from './auth.controller.js';

import { AuthService } from './auth.service.js';

import type { AuthenticationResult } from './interfaces/authentication-result.interface.js';

import type { AuthenticatedUser } from './interfaces/authenticated-user.interface.js';

import {
  REFRESH_TOKEN_COOKIE,
  CSRF_HEADER_VALUE,
} from './constants/auth-cookie.constant.js';

describe('AuthController - Session Security', () => {
  let controller: AuthController;

  let module: TestingModule | undefined;

  let environment: string;

  let apiPrefix: string;

  const rawToken = 'a'.repeat(128);

  const replacementToken = 'b'.repeat(128);

  const authenticatedUser: AuthenticatedUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email: 'citizen@example.test',
    isActive: true,
  };

  const mockAuthenticationResult: AuthenticationResult = {
    response: {
      accessToken: 'mock-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,

      user: {
        ...authenticatedUser,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      },
    },

    session: {
      refreshToken: replacementToken,
      familyId: '550e8400-e29b-41d4-a716-446655440002',
      expiresAt: new Date('2027-01-01T00:00:00Z'),
    },
  };

  const mockAuthService = {
    register: vi.fn(),
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
  };

  const mockConfigService = {
    getOrThrow: vi.fn(),
  };

  const mockThrottlerGuard = {
    canActivate: vi.fn(),
  };

  const mockResponse = {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
  };

  const response = mockResponse as unknown as Response;

  function createRequest(cookies?: Record<string, unknown>): Request {
    return {
      cookies,
    } as unknown as Request;
  }

  function createAuthenticatedRequest(token: string = rawToken): Request {
    return createRequest({
      [REFRESH_TOKEN_COOKIE]: token,
    });
  }

  beforeEach(async () => {
    vi.resetAllMocks();

    environment = 'test';

    apiPrefix = 'api/v1';

    mockThrottlerGuard.canActivate.mockReturnValue(true);

    mockAuthService.refresh.mockResolvedValue(mockAuthenticationResult);

    mockAuthService.logout.mockResolvedValue(undefined);

    mockConfigService.getOrThrow.mockImplementation((key: string) => {
      switch (key) {
        case 'app.apiPrefix':
          return apiPrefix;

        case 'NODE_ENV':
          return environment;

        default:
          throw new Error(`Missing configuration: ${key}`);
      }
    });

    module = await Test.createTestingModule({
      controllers: [AuthController],

      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue(mockThrottlerGuard)
      .compile();

    controller = module.get(AuthController);
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    if (module) {
      await module.close();

      module = undefined;
    }
  });

  describe('Session refresh', () => {
    it('should delegate refresh token rotation to AuthService', async () => {
      await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockAuthService.refresh).toHaveBeenCalledExactlyOnceWith(rawToken);
    });

    it('should return only the public authentication response', async () => {
      const result = await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(result).toEqual(mockAuthenticationResult.response);

      expect(result).not.toHaveProperty('session');

      expect(result).not.toHaveProperty('refreshToken');

      expect(result).not.toHaveProperty('familyId');

      expect(result).not.toHaveProperty('tokenHash');
    });

    it('should set the replacement refresh token cookie', async () => {
      await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockResponse.cookie).toHaveBeenCalledExactlyOnceWith(
        REFRESH_TOKEN_COOKIE,
        replacementToken,
        {
          httpOnly: true,
          secure: false,
          sameSite: 'strict',
          path: '/api/v1/auth',
          expires: mockAuthenticationResult.session.expiresAt,
        },
      );
    });

    it('should enable Secure cookies in production', async () => {
      environment = 'production';

      await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockResponse.cookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        replacementToken,
        expect.objectContaining({
          secure: true,
          httpOnly: true,
          sameSite: 'strict',
        }),
      );
    });

    it('should normalize the cookie path', async () => {
      apiPrefix = '/api/v1/';

      await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockResponse.cookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        replacementToken,
        expect.objectContaining({
          path: '/api/v1/auth',
        }),
      );
    });

    it('should not configure a cookie domain', async () => {
      await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      const options = mockResponse.cookie.mock.calls[0]?.[2];

      expect(options).toBeDefined();

      expect(options).not.toHaveProperty('domain');
    });

    it('should preserve the absolute session expiration', async () => {
      await controller.refresh(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockResponse.cookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        replacementToken,
        expect.objectContaining({
          expires: mockAuthenticationResult.session.expiresAt,
        }),
      );
    });
  });

  describe('Refresh request validation', () => {
    it.each([
      undefined,
      {},
      {
        [REFRESH_TOKEN_COOKIE]: '',
      },
      {
        [REFRESH_TOKEN_COOKIE]: null,
      },
      {
        [REFRESH_TOKEN_COOKIE]: 123,
      },
      {
        [REFRESH_TOKEN_COOKIE]: ['invalid'],
      },
    ])(
      'should reject requests without a valid string cookie',
      async (cookies) => {
        await expect(
          controller.refresh(
            createRequest(cookies),
            CSRF_HEADER_VALUE,
            response,
          ),
        ).rejects.toBeInstanceOf(UnauthorizedException);

        expect(mockAuthService.refresh).not.toHaveBeenCalled();

        expect(mockResponse.cookie).not.toHaveBeenCalled();
      },
    );

    it.each([undefined, '', '0', 'invalid', ' 1 '])(
      'should reject refresh requests with invalid CSRF headers',
      async (header) => {
        await expect(
          controller.refresh(createAuthenticatedRequest(), header, response),
        ).rejects.toBeInstanceOf(ForbiddenException);

        expect(mockAuthService.refresh).not.toHaveBeenCalled();

        expect(mockResponse.cookie).not.toHaveBeenCalled();

        expect(mockResponse.clearCookie).not.toHaveBeenCalled();
      },
    );
  });

  describe('Refresh error handling', () => {
    it('should clear the cookie when refresh authorization fails', async () => {
      const error = new UnauthorizedException(
        'Invalid or expired refresh token',
      );

      mockAuthService.refresh.mockRejectedValueOnce(error);

      await expect(
        controller.refresh(
          createAuthenticatedRequest(),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).rejects.toBe(error);

      expect(mockResponse.clearCookie).toHaveBeenCalledExactlyOnceWith(
        REFRESH_TOKEN_COOKIE,
        {
          httpOnly: true,
          secure: false,
          sameSite: 'strict',
          path: '/api/v1/auth',
        },
      );

      expect(mockResponse.cookie).not.toHaveBeenCalled();
    });

    it('should clear cookies using Secure in production', async () => {
      environment = 'production';

      mockAuthService.refresh.mockRejectedValueOnce(
        new UnauthorizedException(),
      );

      await expect(
        controller.refresh(
          createAuthenticatedRequest(),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(mockResponse.clearCookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        expect.objectContaining({
          secure: true,
        }),
      );
    });

    it('should propagate internal server errors without clearing the cookie', async () => {
      const error = new InternalServerErrorException();

      mockAuthService.refresh.mockRejectedValueOnce(error);

      await expect(
        controller.refresh(
          createAuthenticatedRequest(),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).rejects.toBe(error);

      expect(mockResponse.clearCookie).not.toHaveBeenCalled();

      expect(mockResponse.cookie).not.toHaveBeenCalled();
    });

    it('should propagate unexpected refresh errors', async () => {
      const error = new Error('Unexpected refresh failure');

      mockAuthService.refresh.mockRejectedValueOnce(error);

      await expect(
        controller.refresh(
          createAuthenticatedRequest(),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).rejects.toBe(error);

      expect(mockResponse.clearCookie).not.toHaveBeenCalled();
    });
  });

  describe('Session logout', () => {
    it('should delegate session revocation to AuthService', async () => {
      await controller.logout(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockAuthService.logout).toHaveBeenCalledExactlyOnceWith(rawToken);
    });

    it('should return no response body', async () => {
      await expect(
        controller.logout(
          createAuthenticatedRequest(),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).resolves.toBeUndefined();
    });

    it('should clear the refresh token cookie', async () => {
      await controller.logout(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockResponse.clearCookie).toHaveBeenCalledExactlyOnceWith(
        REFRESH_TOKEN_COOKIE,
        {
          httpOnly: true,
          secure: false,
          sameSite: 'strict',
          path: '/api/v1/auth',
        },
      );
    });

    it('should clear Secure cookies in production', async () => {
      environment = 'production';

      await controller.logout(
        createAuthenticatedRequest(),
        CSRF_HEADER_VALUE,
        response,
      );

      expect(mockResponse.clearCookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        expect.objectContaining({
          secure: true,
          httpOnly: true,
          sameSite: 'strict',
        }),
      );
    });

    it.each([
      undefined,
      {},
      {
        [REFRESH_TOKEN_COOKIE]: '',
      },
      {
        [REFRESH_TOKEN_COOKIE]: null,
      },
      {
        [REFRESH_TOKEN_COOKIE]: 123,
      },
    ])(
      'should clear cookies even without a valid session token',
      async (cookies) => {
        await expect(
          controller.logout(
            createRequest(cookies),
            CSRF_HEADER_VALUE,
            response,
          ),
        ).resolves.toBeUndefined();

        expect(mockAuthService.logout).not.toHaveBeenCalled();

        expect(mockResponse.clearCookie).toHaveBeenCalledTimes(1);
      },
    );

    it('should preserve idempotent logout for invalid refresh tokens', async () => {
      mockAuthService.logout.mockRejectedValueOnce(
        new UnauthorizedException('Invalid or expired refresh token'),
      );

      await expect(
        controller.logout(
          createAuthenticatedRequest('invalid-token'),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).resolves.toBeUndefined();

      expect(mockResponse.clearCookie).toHaveBeenCalledTimes(1);
    });

    it('should propagate database failures during logout', async () => {
      const error = new Error('Database unavailable');

      mockAuthService.logout.mockRejectedValueOnce(error);

      await expect(
        controller.logout(
          createAuthenticatedRequest(),
          CSRF_HEADER_VALUE,
          response,
        ),
      ).rejects.toBe(error);

      expect(mockResponse.clearCookie).not.toHaveBeenCalled();
    });

    it.each([undefined, '', '0', 'invalid', ' 1 '])(
      'should reject logout requests with invalid CSRF headers',
      async (header) => {
        await expect(
          controller.logout(createAuthenticatedRequest(), header, response),
        ).rejects.toBeInstanceOf(ForbiddenException);

        expect(mockAuthService.logout).not.toHaveBeenCalled();

        expect(mockResponse.clearCookie).not.toHaveBeenCalled();
      },
    );
  });

  describe('Authenticated profile', () => {
    it('should return the authenticated user identity', () => {
      const result = controller.getMe(authenticatedUser);

      expect(result).toEqual(authenticatedUser);
    });

    it('should return the profile without invoking authentication services', () => {
      controller.getMe(authenticatedUser);

      expect(mockAuthService.login).not.toHaveBeenCalled();

      expect(mockAuthService.refresh).not.toHaveBeenCalled();

      expect(mockAuthService.logout).not.toHaveBeenCalled();
    });
  });
});
