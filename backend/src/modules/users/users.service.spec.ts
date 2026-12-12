import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';

import { describe, beforeEach, it, expect, vi } from 'vitest';

import { UsersService } from './users.service.js';
import { User } from './entities/user.entity.js';

describe('UsersService', () => {
  let service: UsersService;

  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const roleId = '550e8400-e29b-41d4-a716-446655440001';

  const mockRepository = {
    create: vi.fn(),
    save: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    merge: vi.fn(),
  };

  const createInput = {
    fullName: 'Test User',
    email: 'test@example.com',
    passwordHash: 'test-only-password-hash',
    roleId,
  };

  function createMockUser(): User {
    return Object.assign(new User(), {
      id: userId,
      roleId,
      fullName: 'Test User',
      email: 'test@example.com',
      passwordHash: 'test-only-password-hash',
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
  }

  beforeEach(async () => {
    vi.resetAllMocks();

    const module = await Test.createTestingModule({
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

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a user successfully', async () => {
      const user = createMockUser();

      mockRepository.findOneBy.mockResolvedValue(null);
      mockRepository.create.mockReturnValue(user);
      mockRepository.save.mockResolvedValue(user);

      const result = await service.create(createInput);

      expect(result.id).toBe(userId);
      expect(result.email).toBe(createInput.email);

      expect(mockRepository.create).toHaveBeenCalledWith(createInput);

      expect(mockRepository.save).toHaveBeenCalledWith(user);
    });

    it('should normalize email before creating a user', async () => {
      const user = createMockUser();

      mockRepository.findOneBy.mockResolvedValue(null);
      mockRepository.create.mockReturnValue(user);
      mockRepository.save.mockResolvedValue(user);

      await service.create({
        ...createInput,
        email: '  TEST@EXAMPLE.COM  ',
      });

      expect(mockRepository.findOneBy).toHaveBeenCalledWith({
        email: 'test@example.com',
      });

      expect(mockRepository.create).toHaveBeenCalledWith({
        ...createInput,
        email: 'test@example.com',
      });
    });

    it('should reject invalid user data', async () => {
      await expect(
        service.create({
          ...createInput,
          email: 'invalid-email',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockRepository.save).not.toHaveBeenCalled();
    });

    it('should reject an existing email', async () => {
      mockRepository.findOneBy.mockResolvedValue(createMockUser());

      await expect(service.create(createInput)).rejects.toBeInstanceOf(
        ConflictException,
      );

      expect(mockRepository.save).not.toHaveBeenCalled();
    });

    it('should not expose sensitive fields', async () => {
      const user = createMockUser();

      mockRepository.findOneBy.mockResolvedValue(null);
      mockRepository.create.mockReturnValue(user);
      mockRepository.save.mockResolvedValue(user);

      const result = await service.create(createInput);

      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('refreshTokens');
    });

    it('should handle database unique constraint violations', async () => {
      mockRepository.findOneBy.mockResolvedValue(null);
      mockRepository.create.mockReturnValue(createMockUser());

      const driverError = Object.assign(new Error('Duplicate email'), {
        code: '23505',
        constraint: 'UQ_97672ac88f789774dd47f7c8be3',
      });

      mockRepository.save.mockRejectedValue(
        new QueryFailedError('INSERT', [], driverError),
      );

      await expect(service.create(createInput)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('should reject nonexistent roles', async () => {
      mockRepository.findOneBy.mockResolvedValue(null);
      mockRepository.create.mockReturnValue(createMockUser());

      const driverError = Object.assign(new Error('Invalid role'), {
        code: '23503',
        constraint: 'FK_a2cecd1a3531c0b041e29ba46e1',
      });

      mockRepository.save.mockRejectedValue(
        new QueryFailedError('INSERT', [], driverError),
      );

      await expect(service.create(createInput)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('should propagate unexpected database errors', async () => {
      const error = new Error('Database unavailable');

      mockRepository.findOneBy.mockResolvedValue(null);
      mockRepository.create.mockReturnValue(createMockUser());
      mockRepository.save.mockRejectedValue(error);

      await expect(service.create(createInput)).rejects.toBe(error);
    });
  });

  describe('findAll', () => {
    it('should return users without sensitive fields', async () => {
      mockRepository.find.mockResolvedValue([createMockUser()]);

      const result = await service.findAll();

      expect(result).toHaveLength(1);
      expect(result[0]).not.toHaveProperty('passwordHash');

      expect(mockRepository.find).toHaveBeenCalledWith({
        order: {
          createdAt: 'DESC',
        },
      });
    });

    it('should return an empty array when no users exist', async () => {
      mockRepository.find.mockResolvedValue([]);

      expect(await service.findAll()).toEqual([]);
    });
  });

  describe('findById', () => {
    it('should return a user by ID', async () => {
      mockRepository.findOneBy.mockResolvedValue(createMockUser());

      const result = await service.findById(userId);

      expect(result.id).toBe(userId);
      expect(result).not.toHaveProperty('passwordHash');
    });

    it('should reject an invalid UUID', async () => {
      await expect(service.findById('invalid-id')).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(mockRepository.findOneBy).not.toHaveBeenCalled();
    });

    it('should throw when the user does not exist', async () => {
      mockRepository.findOneBy.mockResolvedValue(null);

      await expect(service.findById(userId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('findByEmail', () => {
    it('should find users using normalized email', async () => {
      mockRepository.findOneBy.mockResolvedValue(createMockUser());

      const result = await service.findByEmail('  TEST@EXAMPLE.COM  ');

      expect(result?.email).toBe('test@example.com');

      expect(mockRepository.findOneBy).toHaveBeenCalledWith({
        email: 'test@example.com',
      });
    });

    it('should return null when the email does not exist', async () => {
      mockRepository.findOneBy.mockResolvedValue(null);

      expect(await service.findByEmail('test@example.com')).toBeNull();
    });

    it('should reject invalid email addresses', async () => {
      await expect(service.findByEmail('invalid-email')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('update', () => {
    it('should update the user full name', async () => {
      const user = createMockUser();

      const updatedUser = Object.assign(new User(), user, {
        fullName: 'Updated User',
      });

      mockRepository.findOneBy.mockResolvedValue(user);

      mockRepository.merge.mockImplementation(
        (entity: User, changes: Partial<User>) =>
          Object.assign(entity, changes),
      );

      mockRepository.save.mockResolvedValue(updatedUser);

      const result = await service.update(userId, {
        fullName: 'Updated User',
      });

      expect(result.id).toBe(userId);
      expect(result.roleId).toBe(roleId);
      expect(result.email).toBe(createInput.email);
      expect(result.fullName).toBe('Updated User');
      expect(result.isActive).toBe(true);

      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('refreshTokens');

      expect(mockRepository.merge).toHaveBeenCalledWith(user, {
        fullName: 'Updated User',
      });

      expect(mockRepository.save).toHaveBeenCalledWith(user);
    });

    it('should normalize updated emails', async () => {
      const user = createMockUser();

      mockRepository.findOneBy
        .mockResolvedValueOnce(user)
        .mockResolvedValueOnce(null);

      mockRepository.merge.mockImplementation(
        (entity: User, changes: Partial<User>) =>
          Object.assign(entity, changes),
      );

      mockRepository.save.mockImplementation(async (entity: User) => entity);

      const result = await service.update(userId, {
        email: '  NEW@EXAMPLE.COM  ',
      });

      expect(result.email).toBe('new@example.com');
    });

    it('should reject duplicate email updates', async () => {
      mockRepository.findOneBy
        .mockResolvedValueOnce(createMockUser())
        .mockResolvedValueOnce(
          Object.assign(new User(), createMockUser(), {
            id: roleId,
            email: 'other@example.com',
          }),
        );

      await expect(
        service.update(userId, {
          email: 'other@example.com',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(mockRepository.save).not.toHaveBeenCalled();
    });

    it('should reject empty updates', async () => {
      await expect(service.update(userId, {})).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('should reject role modifications', async () => {
      await expect(service.update(userId, { roleId })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('should reject password hash modifications', async () => {
      await expect(
        service.update(userId, {
          passwordHash: 'new-hash',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should reject account status modifications', async () => {
      await expect(
        service.update(userId, {
          isActive: false,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should reject updates for nonexistent users', async () => {
      mockRepository.findOneBy.mockResolvedValue(null);

      await expect(
        service.update(userId, {
          fullName: 'Updated User',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
