import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { TokenService } from './services/token.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './services/password.service.js';
import { RefreshTokenService } from './services/refresh-token.service.js';

import { UsersService } from '../users/users.service.js';

import { Role } from '../roles/entities/role.entity.js';
import { RoleName } from '../roles/enums/role-name.enum.js';

describe('AuthService', () => {
  let service: AuthService;
  let module: TestingModule;

  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const roleId = '550e8400-e29b-41d4-a716-446655440001';

  const passwordHash = 'test-only-argon2id-hash';

  const registerInput = {
    fullName: 'Test Citizen',
    email: 'citizen@example.com',
    password: 'SecurePassword2026',
  };

  const mockUser = {
    id: userId,
    roleId,
    fullName: registerInput.fullName,
    email: registerInput.email,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const mockCitizenRole = Object.assign(new Role(), {
    id: roleId,
    name: RoleName.CITIZEN,
    description: 'Citizen role',
  });

  const mockUsersService = {
    findByEmail: vi.fn(),
    create: vi.fn(),
  };

  const mockPasswordService = {
    hash: vi.fn(),
    verify: vi.fn(),
  };

  const mockRoleRepository = {
    findOneBy: vi.fn(),
  };

  const mockTokenService = {
    generateAccessToken: vi.fn(),
    getAccessTokenExpiration: vi.fn(),
  };

  const mockRefreshTokenService = {
    createSession: vi.fn(),
    rotateToken: vi.fn(),
    revokeSession: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    mockUsersService.findByEmail.mockResolvedValue(null);

    mockUsersService.create.mockResolvedValue(mockUser);

    mockPasswordService.hash.mockResolvedValue(passwordHash);

    mockRoleRepository.findOneBy.mockResolvedValue(mockCitizenRole);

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
        {
          provide: RefreshTokenService,
          useValue: mockRefreshTokenService,
        },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  afterEach(async () => {
    await module.close();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('register', () => {
    it('should register a citizen successfully', async () => {
      const result = await service.register(registerInput);

      expect(result).toEqual(mockUser);

      expect(mockUsersService.create).toHaveBeenCalledTimes(1);
    });

    it('should not generate access tokens during registration', async () => {
      await service.register(registerInput);

      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it('should not create refresh token sessions during registration', async () => {
      await service.register(registerInput);

      expect(mockRefreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should normalize email before registration', async () => {
      await service.register({
        ...registerInput,
        email: '  CITIZEN@EXAMPLE.COM  ',
      });

      expect(mockUsersService.findByEmail).toHaveBeenCalledWith(
        'citizen@example.com',
      );

      expect(mockUsersService.create).toHaveBeenCalledWith({
        fullName: registerInput.fullName,
        email: 'citizen@example.com',
        passwordHash,
        roleId,
      });
    });

    it('should trim the citizen full name', async () => {
      await service.register({
        ...registerInput,
        fullName: '  Test Citizen  ',
      });

      expect(mockUsersService.create).toHaveBeenCalledWith({
        fullName: 'Test Citizen',
        email: registerInput.email,
        passwordHash,
        roleId,
      });
    });

    it('should hash the password before creating the user', async () => {
      await service.register(registerInput);

      expect(mockPasswordService.hash).toHaveBeenCalledWith(
        registerInput.password,
      );

      expect(mockUsersService.create).toHaveBeenCalledWith({
        fullName: registerInput.fullName,
        email: registerInput.email,
        passwordHash,
        roleId,
      });
    });

    it('should assign the CITIZEN role automatically', async () => {
      await service.register(registerInput);

      expect(mockRoleRepository.findOneBy).toHaveBeenCalledWith({
        name: RoleName.CITIZEN,
      });

      expect(mockUsersService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          roleId,
        }),
      );
    });

    it('should not send plaintext passwords to UsersService', async () => {
      await service.register(registerInput);

      expect(mockUsersService.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          password: expect.anything(),
        }),
      );
    });

    it('should not expose sensitive fields in the response', async () => {
      const result = await service.register(registerInput);

      expect(result).not.toHaveProperty('password');
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('refreshTokens');
    });

    it('should reject invalid email addresses', async () => {
      await expect(
        service.register({
          ...registerInput,
          email: 'invalid-email',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockUsersService.create).not.toHaveBeenCalled();

      expect(mockPasswordService.hash).not.toHaveBeenCalled();
    });

    it('should reject short passwords', async () => {
      await expect(
        service.register({
          ...registerInput,
          password: '123456',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should reject duplicate email addresses', async () => {
      mockUsersService.findByEmail.mockResolvedValue(mockUser);

      await expect(service.register(registerInput)).rejects.toBeInstanceOf(
        ConflictException,
      );

      expect(mockPasswordService.hash).not.toHaveBeenCalled();

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should reject unauthorized role names', async () => {
      await expect(
        service.register({
          ...registerInput,
          role: RoleName.ADMIN,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should reject unauthorized role IDs', async () => {
      await expect(
        service.register({
          ...registerInput,
          roleId,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should reject unauthorized account status fields', async () => {
      await expect(
        service.register({
          ...registerInput,
          isActive: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should reject client-provided password hashes', async () => {
      await expect(
        service.register({
          ...registerInput,
          passwordHash,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should fail when the CITIZEN role does not exist', async () => {
      mockRoleRepository.findOneBy.mockResolvedValue(null);

      await expect(service.register(registerInput)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );

      expect(mockPasswordService.hash).not.toHaveBeenCalled();

      expect(mockUsersService.create).not.toHaveBeenCalled();
    });

    it('should propagate password hashing errors', async () => {
      const error = new Error('Password hashing failed');

      mockPasswordService.hash.mockRejectedValue(error);

      await expect(service.register(registerInput)).rejects.toBe(error);
    });

    it('should propagate concurrent duplicate email conflicts', async () => {
      mockUsersService.create.mockRejectedValue(
        new ConflictException('Email already registered'),
      );

      await expect(service.register(registerInput)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('should propagate unexpected user creation errors', async () => {
      const error = new Error('Database unavailable');

      mockUsersService.create.mockRejectedValue(error);

      await expect(service.register(registerInput)).rejects.toBe(error);
    });
  });
});
