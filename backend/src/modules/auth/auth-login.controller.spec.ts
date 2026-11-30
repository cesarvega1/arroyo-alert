import {
  BadRequestException,
  UnauthorizedException,
  InternalServerErrorException,
  ForbiddenException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { ThrottlerGuard } from '@nestjs/throttler';

import type { Response } from 'express';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

import {
  REFRESH_TOKEN_COOKIE,
  CSRF_HEADER_VALUE,
} from './constants/auth-cookie.constant.js';

describe('AuthController - Login', () => {
  let controller: AuthController;
  let module: TestingModule | undefined;

  const loginInput = {
    email: 'citizen@example.com',
    password: 'SecurePassword2026',
  };

  const mockUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email: loginInput.email,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const mockLoginResponse = {
    accessToken: 'mock-jwt-access-token',
    tokenType: 'Bearer' as const,
    expiresIn: 900,
    user: mockUser,
  };

  const mockSession = {
    refreshToken: 'a'.repeat(128),
    familyId: '550e8400-e29b-41d4-a716-446655440002',
    expiresAt: new Date('2027-01-01T00:00:00Z'),
  };

  const mockAuthenticationResult = {
    response: mockLoginResponse,
    session: mockSession,
  };

  const mockAuthService = {
    register: vi.fn(),
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
  };

  const mockThrottlerGuard = {
    canActivate: vi.fn(),
  };

  const mockConfigService = {
    getOrThrow: vi.fn(),
  };

  const mockResponse = {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
  };

  const response = mockResponse as unknown as Response;

  let environment: string;
  let apiPrefix: string;

  beforeEach(async () => {
    vi.resetAllMocks();

    environment = 'test';
    apiPrefix = 'api/v1';

    mockThrottlerGuard.canActivate.mockReturnValue(true);

    mockAuthService.login.mockResolvedValue(mockAuthenticationResult);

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
    if (module) {
      await module.close();
      module = undefined;
    }
  });

  // Controller initialization

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Login behavior

  it('should delegate login to AuthService', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockAuthService.login).toHaveBeenCalledWith(loginInput);

    expect(mockAuthService.login).toHaveBeenCalledTimes(1);
  });

  it('should return the login response with an access token', async () => {
    const result = await controller.login(
      loginInput,
      CSRF_HEADER_VALUE,
      response,
    );

    expect(result).toEqual(mockLoginResponse);

    expect(result.accessToken).toBe('mock-jwt-access-token');

    expect(result.tokenType).toBe('Bearer');

    expect(result.expiresIn).toBe(900);
  });

  it('should not expose sensitive authentication fields', async () => {
    const result = await controller.login(
      loginInput,
      CSRF_HEADER_VALUE,
      response,
    );

    expect(result).not.toHaveProperty('password');

    expect(result).not.toHaveProperty('passwordHash');

    expect(result).not.toHaveProperty('refreshTokens');

    expect(result).not.toHaveProperty('refreshToken');

    expect(result).not.toHaveProperty('session');

    expect(result).not.toHaveProperty('familyId');

    expect(result).not.toHaveProperty('tokenHash');

    expect(result.user).not.toHaveProperty('password');

    expect(result.user).not.toHaveProperty('passwordHash');
  });

  // Error handling

  it('should propagate invalid login data errors', async () => {
    mockAuthService.login.mockRejectedValue(
      new BadRequestException('Invalid login data'),
    );

    await expect(
      controller.login(loginInput, CSRF_HEADER_VALUE, response),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should propagate unauthorized errors', async () => {
    mockAuthService.login.mockRejectedValue(
      new UnauthorizedException('Invalid credentials'),
    );

    await expect(
      controller.login(loginInput, CSRF_HEADER_VALUE, response),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('should propagate internal server errors', async () => {
    mockAuthService.login.mockRejectedValue(new InternalServerErrorException());

    await expect(
      controller.login(loginInput, CSRF_HEADER_VALUE, response),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('should propagate unexpected service errors', async () => {
    const error = new Error('Unexpected service failure');

    mockAuthService.login.mockRejectedValue(error);

    await expect(
      controller.login(loginInput, CSRF_HEADER_VALUE, response),
    ).rejects.toBe(error);
  });

  // Refresh token cookies

  it('should set the refresh token cookie', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.any(Object),
    );

    expect(mockResponse.cookie).toHaveBeenCalledTimes(1);
  });

  it('should configure the refresh token cookie as HttpOnly', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.objectContaining({
        httpOnly: true,
      }),
    );
  });

  it('should configure the cookie with SameSite Strict', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.objectContaining({
        sameSite: 'strict',
      }),
    );
  });

  it('should restrict the cookie to authentication endpoints', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.objectContaining({
        path: '/api/v1/auth',
      }),
    );
  });

  it('should use the original session expiration date', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.objectContaining({
        expires: mockSession.expiresAt,
      }),
    );
  });

  it('should enable secure cookies in production', async () => {
    environment = 'production';

    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.objectContaining({
        secure: true,
      }),
    );
  });

  it.each(['development', 'test'])(
    'should allow local HTTP cookies in %s',
    async (currentEnvironment) => {
      environment = currentEnvironment;

      await controller.login(loginInput, CSRF_HEADER_VALUE, response);

      expect(mockResponse.cookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        mockSession.refreshToken,
        expect.objectContaining({
          secure: false,
        }),
      );
    },
  );

  it('should normalize the API prefix when setting cookies', async () => {
    apiPrefix = '/api/v1/';

    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      mockSession.refreshToken,
      expect.objectContaining({
        path: '/api/v1/auth',
      }),
    );
  });

  it('should not configure a cookie domain', async () => {
    await controller.login(loginInput, CSRF_HEADER_VALUE, response);

    const cookieOptions = mockResponse.cookie.mock.calls[0]?.[2];

    expect(cookieOptions).toBeDefined();

    expect(cookieOptions).not.toHaveProperty('domain');
  });

  it('should not set a refresh token cookie when authentication fails', async () => {
    mockAuthService.login.mockRejectedValue(
      new UnauthorizedException('Invalid credentials'),
    );

    await expect(
      controller.login(loginInput, CSRF_HEADER_VALUE, response),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(mockResponse.cookie).not.toHaveBeenCalled();
  });

  // CSRF protection

  it('should reject login requests without a CSRF header', async () => {
    await expect(
      controller.login(loginInput, undefined, response),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(mockAuthService.login).not.toHaveBeenCalled();

    expect(mockResponse.cookie).not.toHaveBeenCalled();
  });

  it.each(['', '0', 'invalid', ' 1 '])(
    'should reject invalid CSRF header: %s',
    async (header) => {
      await expect(
        controller.login(loginInput, header, response),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(mockAuthService.login).not.toHaveBeenCalled();

      expect(mockResponse.cookie).not.toHaveBeenCalled();
    },
  );

  it('should accept login requests with a valid CSRF header', async () => {
    await expect(
      controller.login(loginInput, CSRF_HEADER_VALUE, response),
    ).resolves.toEqual(mockLoginResponse);

    expect(mockAuthService.login).toHaveBeenCalledTimes(1);
  });
});
