import { UnauthorizedException, NotFoundException } from '@nestjs/common';

import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AuthService } from './auth.service.js';

import { PasswordService } from './services/password.service.js';
import { TokenService } from './services/token.service.js';
import { RefreshTokenService } from './services/refresh-token.service.js';

import { UsersService } from '../users/users.service.js';
import { Role } from '../roles/entities/role.entity.js';

describe('AuthService - Refresh and Logout', () => {
  let service: AuthService;
  let module: TestingModule | undefined;

  const userId = '550e8400-e29b-41d4-a716-446655440000';

  const roleId = '550e8400-e29b-41d4-a716-446655440001';

  const familyId = '550e8400-e29b-41d4-a716-446655440002';

  const originalRefreshToken = 'a'.repeat(128);

  const rotatedRefreshToken = 'b'.repeat(128);

  const accessToken = 'mock-jwt-access-token';

  const expiresAt = new Date('2027-01-01T00:00:00Z');

  const mockUser = {
    id: userId,
    roleId,
    fullName: 'Test Citizen',
    email: 'citizen@example.com',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const mockRotation = {
    userId,
    familyId,
    refreshToken: rotatedRefreshToken,
    expiresAt,
  };

  const mockUsersService = {
    findById: vi.fn(),
  };

  const mockPasswordService = {
    hash: vi.fn(),
    verify: vi.fn(),
    verifyDummy: vi.fn(),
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

    mockUsersService.findById.mockResolvedValue(mockUser);

    mockTokenService.generateAccessToken.mockResolvedValue(accessToken);

    mockTokenService.getAccessTokenExpiration.mockReturnValue(900);

    mockRefreshTokenService.rotateToken.mockResolvedValue(mockRotation);

    mockRefreshTokenService.revokeSession.mockResolvedValue(undefined);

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
    if (module) {
      await module.close();
      module = undefined;
    }
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('Refresh', () => {
    it('should refresh an authenticated session', async () => {
      const result = await service.refresh(originalRefreshToken);

      expect(result).toEqual({
        response: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: 900,
          user: mockUser,
        },
        session: {
          refreshToken: rotatedRefreshToken,
          familyId,
          expiresAt,
        },
      });
    });

    it('should delegate token rotation to RefreshTokenService', async () => {
      await service.refresh(originalRefreshToken);

      expect(mockRefreshTokenService.rotateToken).toHaveBeenCalledWith(
        originalRefreshToken,
      );

      expect(mockRefreshTokenService.rotateToken).toHaveBeenCalledTimes(1);
    });

    it('should retrieve the user associated with the session', async () => {
      await service.refresh(originalRefreshToken);

      expect(mockUsersService.findById).toHaveBeenCalledWith(userId);
    });

    it('should generate a new access token for the user', async () => {
      await service.refresh(originalRefreshToken);

      expect(mockTokenService.generateAccessToken).toHaveBeenCalledWith(userId);

      expect(mockTokenService.generateAccessToken).toHaveBeenCalledTimes(1);
    });

    it('should preserve the original session expiration', async () => {
      const result = await service.refresh(originalRefreshToken);

      expect(result.session.expiresAt).toEqual(expiresAt);
    });

    it('should preserve the session family identifier', async () => {
      const result = await service.refresh(originalRefreshToken);

      expect(result.session.familyId).toBe(familyId);
    });

    it('should return the rotated refresh token', async () => {
      const result = await service.refresh(originalRefreshToken);

      expect(result.session.refreshToken).toBe(rotatedRefreshToken);

      expect(result.session.refreshToken).not.toBe(originalRefreshToken);
    });

    it('should return the configured access token expiration', async () => {
      const result = await service.refresh(originalRefreshToken);

      expect(result.response.expiresIn).toBe(900);

      expect(mockTokenService.getAccessTokenExpiration).toHaveBeenCalledTimes(
        1,
      );
    });

    it('should not expose refresh token information in the public response', async () => {
      const result = await service.refresh(originalRefreshToken);

      expect(result.response).not.toHaveProperty('refreshToken');

      expect(result.response).not.toHaveProperty('familyId');

      expect(result.response).not.toHaveProperty('tokenHash');

      expect(result.response).not.toHaveProperty('session');

      expect(result.response).not.toHaveProperty('expiresAt');
    });

    it('should not create a new session family during refresh', async () => {
      await service.refresh(originalRefreshToken);

      expect(mockRefreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should not revoke a successfully refreshed session', async () => {
      await service.refresh(originalRefreshToken);

      expect(mockRefreshTokenService.revokeSession).not.toHaveBeenCalled();
    });

    it('should reject invalid refresh tokens', async () => {
      mockRefreshTokenService.rotateToken.mockRejectedValue(
        new UnauthorizedException('Invalid or expired refresh token'),
      );

      await expect(
        service.refresh(originalRefreshToken),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(mockUsersService.findById).not.toHaveBeenCalled();

      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();

      expect(mockRefreshTokenService.revokeSession).not.toHaveBeenCalled();
    });

    it('should reject inactive users and revoke the rotated session', async () => {
      mockUsersService.findById.mockResolvedValue({
        ...mockUser,
        isActive: false,
      });

      await expect(service.refresh(originalRefreshToken)).rejects.toThrow(
        'Invalid or expired refresh token',
      );

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledWith(
        rotatedRefreshToken,
      );

      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it('should reject nonexistent users and revoke the rotated session', async () => {
      mockUsersService.findById.mockRejectedValue(
        new NotFoundException('User not found'),
      );

      await expect(
        service.refresh(originalRefreshToken),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledWith(
        rotatedRefreshToken,
      );

      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it('should revoke the rotated session when access token generation fails', async () => {
      const error = new Error('Access token generation failed');

      mockTokenService.generateAccessToken.mockRejectedValue(error);

      await expect(service.refresh(originalRefreshToken)).rejects.toBe(error);

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledWith(
        rotatedRefreshToken,
      );

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledTimes(1);
    });

    it('should revoke the rotated session when user retrieval fails', async () => {
      const error = new Error('Database unavailable');

      mockUsersService.findById.mockRejectedValue(error);

      await expect(service.refresh(originalRefreshToken)).rejects.toBe(error);

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledWith(
        rotatedRefreshToken,
      );
    });

    it('should propagate unexpected rotation errors', async () => {
      const error = new Error('Token rotation failed');

      mockRefreshTokenService.rotateToken.mockRejectedValue(error);

      await expect(service.refresh(originalRefreshToken)).rejects.toBe(error);

      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();

      expect(mockRefreshTokenService.revokeSession).not.toHaveBeenCalled();
    });

    it('should reject authentication when compensating revocation fails', async () => {
      mockTokenService.generateAccessToken.mockRejectedValue(
        new Error('Access token generation failed'),
      );

      const revocationError = new Error('Session revocation failed');

      mockRefreshTokenService.revokeSession.mockRejectedValue(revocationError);

      await expect(service.refresh(originalRefreshToken)).rejects.toBe(
        revocationError,
      );

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledWith(
        rotatedRefreshToken,
      );
    });
  });

  describe('Logout', () => {
    it('should revoke the requested session', async () => {
      await service.logout(originalRefreshToken);

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledWith(
        originalRefreshToken,
      );

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledTimes(1);
    });

    it('should return no response body', async () => {
      await expect(
        service.logout(originalRefreshToken),
      ).resolves.toBeUndefined();
    });

    it('should not generate new tokens during logout', async () => {
      await service.logout(originalRefreshToken);

      expect(mockTokenService.generateAccessToken).not.toHaveBeenCalled();

      expect(mockRefreshTokenService.createSession).not.toHaveBeenCalled();

      expect(mockRefreshTokenService.rotateToken).not.toHaveBeenCalled();
    });

    it('should delegate repeated logout requests', async () => {
      await service.logout(originalRefreshToken);

      await service.logout(originalRefreshToken);

      expect(mockRefreshTokenService.revokeSession).toHaveBeenCalledTimes(2);
    });

    it('should propagate unauthorized logout errors', async () => {
      mockRefreshTokenService.revokeSession.mockRejectedValue(
        new UnauthorizedException('Invalid or expired refresh token'),
      );

      await expect(service.logout(originalRefreshToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('should propagate unexpected revocation errors', async () => {
      const error = new Error('Session revocation failed');

      mockRefreshTokenService.revokeSession.mockRejectedValue(error);

      await expect(service.logout(originalRefreshToken)).rejects.toBe(error);
    });
  });
});
