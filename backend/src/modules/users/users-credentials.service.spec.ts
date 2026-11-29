import { BadRequestException } from '@nestjs/common';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { UsersService } from './users.service.js';
import { User } from './entities/user.entity.js';

describe('UsersService - Credentials', () => {
  let service: UsersService;
  let module: TestingModule | undefined;

  const email = 'citizen@example.com';

  const mockUser = Object.assign(new User(), {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email,
    passwordHash: 'test-only-argon2id-hash',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  });

  const mockQueryBuilder = {
    addSelect: vi.fn(),
    where: vi.fn(),
    getOne: vi.fn(),
  };

  const mockRepository = {
    createQueryBuilder: vi.fn(),
    findOneBy: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    mockQueryBuilder.addSelect.mockReturnValue(mockQueryBuilder);

    mockQueryBuilder.where.mockReturnValue(mockQueryBuilder);

    mockQueryBuilder.getOne.mockResolvedValue(mockUser);

    mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);

    mockRepository.findOneBy.mockResolvedValue(mockUser);

    module = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get(UsersService);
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

  describe('findByEmailWithCredentials', () => {
    it('should return a user with credentials', async () => {
      const result = await service.findByEmailWithCredentials(email);

      expect(result).toEqual(mockUser);

      expect(result?.passwordHash).toBe(mockUser.passwordHash);
    });

    it('should create a query builder with the user alias', async () => {
      await service.findByEmailWithCredentials(email);

      expect(mockRepository.createQueryBuilder).toHaveBeenCalledWith('user');

      expect(mockRepository.createQueryBuilder).toHaveBeenCalledTimes(1);
    });

    it('should explicitly select the password hash', async () => {
      await service.findByEmailWithCredentials(email);

      expect(mockQueryBuilder.addSelect).toHaveBeenCalledWith(
        'user.passwordHash',
      );
    });

    it('should query the user using a parameterized email', async () => {
      await service.findByEmailWithCredentials(email);

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'user.email = :email',
        {
          email,
        },
      );
    });

    it('should normalize email addresses', async () => {
      await service.findByEmailWithCredentials('  CITIZEN@EXAMPLE.COM  ');

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'user.email = :email',
        {
          email: 'citizen@example.com',
        },
      );
    });

    it('should retrieve a single user', async () => {
      await service.findByEmailWithCredentials(email);

      expect(mockQueryBuilder.getOne).toHaveBeenCalledTimes(1);
    });

    it('should return null when the user does not exist', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      const result = await service.findByEmailWithCredentials(email);

      expect(result).toBeNull();
    });

    it('should return credentials for inactive users', async () => {
      const inactiveUser = Object.assign(new User(), mockUser, {
        isActive: false,
      });

      mockQueryBuilder.getOne.mockResolvedValue(inactiveUser);

      const result = await service.findByEmailWithCredentials(email);

      expect(result?.isActive).toBe(false);

      expect(result?.passwordHash).toBe(mockUser.passwordHash);
    });

    it('should reject invalid email addresses', async () => {
      await expect(
        service.findByEmailWithCredentials('invalid-email'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should reject empty email addresses', async () => {
      await expect(
        service.findByEmailWithCredentials(''),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should reject email addresses longer than 254 characters', async () => {
      const longEmail = `${'a'.repeat(250)}@example.com`;

      await expect(
        service.findByEmailWithCredentials(longEmail),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should not query the database for invalid emails', async () => {
      await expect(
        service.findByEmailWithCredentials('invalid-email'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockRepository.createQueryBuilder).not.toHaveBeenCalled();

      expect(mockQueryBuilder.getOne).not.toHaveBeenCalled();
    });

    it('should propagate unexpected database errors', async () => {
      const error = new Error('Database unavailable');

      mockQueryBuilder.getOne.mockRejectedValue(error);

      await expect(service.findByEmailWithCredentials(email)).rejects.toBe(
        error,
      );
    });
  });

  describe('credential protection', () => {
    it('should not expose password hashes in regular email queries', async () => {
      const result = await service.findByEmail(email);

      expect(result).toEqual({
        id: mockUser.id,
        roleId: mockUser.roleId,
        fullName: mockUser.fullName,
        email: mockUser.email,
        isActive: mockUser.isActive,
        createdAt: mockUser.createdAt,
        updatedAt: mockUser.updatedAt,
      });

      expect(result).not.toHaveProperty('passwordHash');
    });

    it('should not expose other sensitive fields in regular queries', async () => {
      const result = await service.findByEmail(email);

      expect(result).not.toHaveProperty('password');

      expect(result).not.toHaveProperty('refreshTokens');

      expect(result).not.toHaveProperty('passwordHash');
    });
  });
});
