import {
  BadRequestException,
  UnauthorizedException,
  InternalServerErrorException,
} from '@nestjs/common';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { ThrottlerGuard } from '@nestjs/throttler';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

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

  const mockAuthService = {
    login: vi.fn(),
  };

  const mockThrottlerGuard = {
    canActivate: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    mockThrottlerGuard.canActivate.mockReturnValue(true);

    mockAuthService.login.mockResolvedValue(mockUser);

    module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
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

  it('should delegate login to AuthService', async () => {
    await controller.login(loginInput);

    expect(mockAuthService.login).toHaveBeenCalledWith(loginInput);

    expect(mockAuthService.login).toHaveBeenCalledTimes(1);
  });

  it('should return the authenticated user', async () => {
    const result = await controller.login(loginInput);

    expect(result).toEqual(mockUser);
  });

  it('should not expose sensitive authentication fields', async () => {
    const result = await controller.login(loginInput);

    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('refreshTokens');
    expect(result).not.toHaveProperty('accessToken');
    expect(result).not.toHaveProperty('refreshToken');
  });

  it('should propagate invalid login data errors', async () => {
    mockAuthService.login.mockRejectedValue(
      new BadRequestException('Invalid login data'),
    );

    await expect(controller.login(loginInput)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('should propagate unauthorized errors', async () => {
    mockAuthService.login.mockRejectedValue(
      new UnauthorizedException('Invalid credentials'),
    );

    await expect(controller.login(loginInput)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('should propagate internal server errors', async () => {
    mockAuthService.login.mockRejectedValue(new InternalServerErrorException());

    await expect(controller.login(loginInput)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('should propagate unexpected service errors', async () => {
    const error = new Error('Unexpected service failure');

    mockAuthService.login.mockRejectedValue(error);

    await expect(controller.login(loginInput)).rejects.toBe(error);
  });
});
