import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { ThrottlerGuard } from '@nestjs/throttler';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

describe('AuthController', () => {
  let controller: AuthController;
  let module: TestingModule | undefined;

  const registerInput = {
    fullName: 'Test Citizen',
    email: 'citizen@example.com',
    password: 'SecurePassword2026',
  };

  const mockUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: registerInput.fullName,
    email: registerInput.email,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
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

  beforeEach(async () => {
    vi.resetAllMocks();

    mockThrottlerGuard.canActivate.mockReturnValue(true);

    mockConfigService.getOrThrow.mockImplementation((key: string) => {
      switch (key) {
        case 'app.apiPrefix':
          return 'api/v1';

        case 'NODE_ENV':
          return 'test';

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

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('register', () => {
    it('should delegate registration to AuthService', async () => {
      mockAuthService.register.mockResolvedValue(mockUser);

      await controller.register(registerInput);

      expect(mockAuthService.register).toHaveBeenCalledWith(registerInput);

      expect(mockAuthService.register).toHaveBeenCalledTimes(1);
    });

    it('should return the registered citizen', async () => {
      mockAuthService.register.mockResolvedValue(mockUser);

      const result = await controller.register(registerInput);

      expect(result).toEqual(mockUser);
    });

    it('should propagate invalid registration errors', async () => {
      mockAuthService.register.mockRejectedValue(
        new BadRequestException('Invalid registration data'),
      );

      await expect(controller.register(registerInput)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('should propagate duplicate email conflicts', async () => {
      mockAuthService.register.mockRejectedValue(
        new ConflictException('Email already registered'),
      );

      await expect(controller.register(registerInput)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('should propagate internal server errors', async () => {
      mockAuthService.register.mockRejectedValue(
        new InternalServerErrorException(
          'Registration is currently unavailable',
        ),
      );

      await expect(controller.register(registerInput)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });

    it('should not authenticate the user automatically during registration', async () => {
      mockAuthService.register.mockResolvedValue(mockUser);

      await controller.register(registerInput);

      expect(mockAuthService.login).not.toHaveBeenCalled();

      expect(mockAuthService.refresh).not.toHaveBeenCalled();
    });

    it('should not expose sensitive fields during registration', async () => {
      mockAuthService.register.mockResolvedValue(mockUser);

      const result = await controller.register(registerInput);

      expect(result).not.toHaveProperty('password');
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('accessToken');
      expect(result).not.toHaveProperty('refreshToken');
      expect(result).not.toHaveProperty('refreshTokens');
      expect(result).not.toHaveProperty('session');
    });
  });
});
