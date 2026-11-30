import { BadRequestException, UnauthorizedException } from '@nestjs/common';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { TokenService } from './services/token.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './services/password.service.js';

import { UsersService } from '../users/users.service.js';
import { User } from '../users/entities/user.entity.js';

import { Role } from '../roles/entities/role.entity.js';

describe('AuthService - Login', () => {
  let service: AuthService;
  let module: TestingModule | undefined;

  const loginInput = {
    email: 'citizen@example.com',
    password: 'SecurePassword2026',
  };

  const passwordHash = 'test-only-argon2id-hash';

  const mockUser = Object.assign(new User(), {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email: loginInput.email,
    passwordHash,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  });

  const mockUsersService = {
    findByEmailWithCredentials: vi.fn(),
  };

  const mockPasswordService = {
    verify: vi.fn(),
    verifyDummy: vi.fn(),
  };

  const mockRoleRepository = {
    findOneBy: vi.fn(),
  };

  const mockAccessToken = 'mock-jwt-access-token';

  const mockTokenService = {
    generateAccessToken: vi.fn(),
    getAccessTokenExpiration: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    mockUsersService.findByEmailWithCredentials.mockResolvedValue(mockUser);

    mockPasswordService.verify.mockResolvedValue(true);

    mockPasswordService.verifyDummy.mockResolvedValue(undefined);

    mockTokenService.generateAccessToken.mockResolvedValue(mockAccessToken);

    mockTokenService.getAccessTokenExpiration.mockReturnValue(900);

    module = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
        {
          provide: PasswordService,
          useValue: mockPasswordService,
        },
        {
          provide: getRepositoryToken(Role),
          useValue: mockRoleRepository,
        },
        {
          provide: TokenService,
          useValue: mockTokenService,
        },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  afterEach(async () => {
    if (module) {
      await module.close();
      module = undefined;
    }
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should authenticate a user with valid credentials', async () => {
    const result = await service.login(loginInput);

    expect(result).toEqual({
      accessToken: mockAccessToken,
      tokenType: 'Bearer',
      expiresIn: 900,

      user: {
        id: mockUser.id,
        roleId: mockUser.roleId,
        fullName: mockUser.fullName,
        email: mockUser.email,
        isActive: true,
        createdAt: mockUser.createdAt,
        updatedAt: mockUser.updatedAt,
      },
    });
  });

  it('should query the user with credentials', async () => {
    await service.login(loginInput);

    expect(mockUsersService.findByEmailWithCredentials).toHaveBeenCalledWith(
      loginInput.email,
    );

    expect(mockUsersService.findByEmailWithCredentials).toHaveBeenCalledTimes(
      1,
    );
  });

  it('should normalize the email before authentication', async () => {
    await service.login({
      ...loginInput,
      email: '  CITIZEN@EXAMPLE.COM  ',
    });

    expect(mockUsersService.findByEmailWithCredentials).toHaveBeenCalledWith(
      'citizen@example.com',
    );
  });

  it('should verify the password against the stored hash', async () => {
    await service.login(loginInput);

    expect(mockPasswordService.verify).toHaveBeenCalledWith(
      loginInput.password,
      passwordHash,
    );

    expect(mockPasswordService.verify).toHaveBeenCalledTimes(1);
  });

  it('should preserve password whitespace', async () => {
    const password = '  SecurePassword2026  ';

    await service.login({
      ...loginInput,
      password,
    });

    expect(mockPasswordService.verify).toHaveBeenCalledWith(
      password,
      passwordHash,
    );
  });

  it('should reject incorrect passwords', async () => {
    mockPasswordService.verify.mockResolvedValue(false);

    await expect(service.login(loginInput)).rejects.toThrow(
      'Invalid credentials',
    );
  });

  it('should reject nonexistent users', async () => {
    mockUsersService.findByEmailWithCredentials.mockResolvedValue(null);

    await expect(service.login(loginInput)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('should perform dummy verification for nonexistent users', async () => {
    mockUsersService.findByEmailWithCredentials.mockResolvedValue(null);

    await expect(service.login(loginInput)).rejects.toThrow(
      'Invalid credentials',
    );

    expect(mockPasswordService.verifyDummy).toHaveBeenCalledWith(
      loginInput.password,
    );

    expect(mockPasswordService.verifyDummy).toHaveBeenCalledTimes(1);

    expect(mockPasswordService.verify).not.toHaveBeenCalled();
  });

  it('should not perform dummy verification for existing users', async () => {
    await service.login(loginInput);

    expect(mockPasswordService.verifyDummy).not.toHaveBeenCalled();
  });

  it('should reject inactive users with valid passwords', async () => {
    const inactiveUser = Object.assign(new User(), mockUser, {
      isActive: false,
    });

    mockUsersService.findByEmailWithCredentials.mockResolvedValue(inactiveUser);

    await expect(service.login(loginInput)).rejects.toThrow(
      'Invalid credentials',
    );

    expect(mockPasswordService.verify).toHaveBeenCalledWith(
      loginInput.password,
      passwordHash,
    );
  });

  it('should reject inactive users with incorrect passwords', async () => {
    const inactiveUser = Object.assign(new User(), mockUser, {
      isActive: false,
    });

    mockUsersService.findByEmailWithCredentials.mockResolvedValue(inactiveUser);

    mockPasswordService.verify.mockResolvedValue(false);

    await expect(service.login(loginInput)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('should return identical errors for authentication failures', async () => {
    const expectedError = new UnauthorizedException(
      'Invalid credentials',
    ).getResponse();

    mockUsersService.findByEmailWithCredentials.mockResolvedValueOnce(null);

    const missingUserError = await service
      .login(loginInput)
      .catch((error: unknown) => error);

    mockPasswordService.verify.mockResolvedValueOnce(false);

    const invalidPasswordError = await service
      .login(loginInput)
      .catch((error: unknown) => error);

    const inactiveUser = Object.assign(new User(), mockUser, {
      isActive: false,
    });

    mockUsersService.findByEmailWithCredentials.mockResolvedValueOnce(
      inactiveUser,
    );

    const inactiveUserError = await service
      .login(loginInput)
      .catch((error: unknown) => error);

    for (const error of [
      missingUserError,
      invalidPasswordError,
      inactiveUserError,
    ]) {
      expect(error).toBeInstanceOf(UnauthorizedException);

      if (error instanceof UnauthorizedException) {
        expect(error.getStatus()).toBe(401);

        expect(error.getResponse()).toEqual(expectedError);
      }
    }
  });

  it('should not expose sensitive authentication fields', async () => {
    const result = await service.login(loginInput);

    expect(result.user).not.toHaveProperty('password');
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.user).not.toHaveProperty('refreshTokens');
    expect(result.user).not.toHaveProperty('accessToken');
    expect(result.user).not.toHaveProperty('refreshToken');

    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('refreshToken');
    expect(result).not.toHaveProperty('refreshTokens');
  });

  it('should reject invalid email addresses', async () => {
    await expect(
      service.login({
        ...loginInput,
        email: 'invalid-email',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject empty passwords', async () => {
    await expect(
      service.login({
        ...loginInput,
        password: '',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject missing credentials', async () => {
    await expect(service.login({})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject unauthorized role assignments', async () => {
    await expect(
      service.login({
        ...loginInput,
        role: 'ADMIN',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should reject client-provided password hashes', async () => {
    await expect(
      service.login({
        ...loginInput,
        passwordHash: 'client-provided-hash',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should not query the database for invalid input', async () => {
    await expect(service.login({})).rejects.toBeInstanceOf(BadRequestException);

    expect(mockUsersService.findByEmailWithCredentials).not.toHaveBeenCalled();

    expect(mockPasswordService.verify).not.toHaveBeenCalled();

    expect(mockPasswordService.verifyDummy).not.toHaveBeenCalled();
  });

  it('should propagate unexpected database errors', async () => {
    const error = new Error('Database unavailable');

    mockUsersService.findByEmailWithCredentials.mockRejectedValue(error);

    await expect(service.login(loginInput)).rejects.toBe(error);
  });

  it('should propagate unexpected password verification errors', async () => {
    const error = new Error('Password verification failed');

    mockPasswordService.verify.mockRejectedValue(error);

    await expect(service.login(loginInput)).rejects.toBe(error);
  });

  it('should propagate unexpected dummy verification errors', async () => {
    const error = new Error('Dummy verification failed');

    mockUsersService.findByEmailWithCredentials.mockResolvedValue(null);

    mockPasswordService.verifyDummy.mockRejectedValue(error);

    await expect(service.login(loginInput)).rejects.toBe(error);
  });

  it('should generate an access token for the authenticated user', async () => {
    await service.login(loginInput);

    expect(mockTokenService.generateAccessToken).toHaveBeenCalledWith(
      mockUser.id,
    );

    expect(mockTokenService.generateAccessToken).toHaveBeenCalledTimes(1);
  });

  it('should return the configured access-token expiration', async () => {
    await service.login(loginInput);

    expect(mockTokenService.getAccessTokenExpiration).toHaveBeenCalledTimes(1);
  });

  it('should not generate tokens when credentials are invalid', async () => {
    mockPasswordService.verify.mockResolvedValue(false);

    await expect(service.login(loginInput)).rejects.toThrow(
      'Invalid credentials',
    );

    expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
  });

  it('should not generate tokens for inactive users', async () => {
    const inactiveUser = Object.assign(new User(), mockUser, {
      isActive: false,
    });

    mockUsersService.findByEmailWithCredentials.mockResolvedValue(inactiveUser);

    await expect(service.login(loginInput)).rejects.toThrow(
      'Invalid credentials',
    );

    expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
  });
});
