import {
  UnauthorizedException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { Test } from '@nestjs/testing';

import type { TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { AuthService } from './auth.service.js';

import { UsersService } from '../users/users.service.js';

import { PasswordService } from './services/password.service.js';

import { TokenService } from './services/token.service.js';

import { RefreshTokenService } from './services/refresh-token.service.js';

import { Role } from '../roles/entities/role.entity.js';

import { RoleName } from '../roles/enums/role-name.enum.js';

describe('AuthService - Security and Failure Isolation', () => {
  let service: AuthService;

  let module: TestingModule;

  const userId = '550e8400-e29b-41d4-a716-446655440000';

  const roleId = '550e8400-e29b-41d4-a716-446655440001';

  const familyId = '550e8400-e29b-41d4-a716-446655440002';

  const rawToken = 'a'.repeat(128);

  const rotatedToken = 'b'.repeat(128);

  const accessToken = 'mock-access-token';

  const expiresAt = new Date('2027-01-01T00:00:00Z');

  const passwordHash = 'test-only-password-hash';

  const credentials = {
    email: 'citizen@example.test',
    password: 'SecurePassword2026',
  };

  const registrationInput = {
    fullName: 'Security Test Citizen',
    ...credentials,
  };

  const mockUser = {
    id: userId,
    roleId,
    fullName: registrationInput.fullName,
    email: credentials.email,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const mockCredentialUser = {
    ...mockUser,
    passwordHash,
  };

  const mockSession = {
    refreshToken: rotatedToken,
    familyId,
    expiresAt,
  };

  const mockRotation = {
    ...mockSession,
    userId,
  };

  const usersService = {
    findByEmail: vi.fn(),
    findByEmailWithCredentials: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
  };

  const passwordService = {
    hash: vi.fn(),
    verify: vi.fn(),
    verifyDummy: vi.fn(),
  };

  const roleRepository = {
    findOneBy: vi.fn(),
  };

  const tokenService = {
    generateAccessToken: vi.fn(),
    getAccessTokenExpiration: vi.fn(),
  };

  const refreshTokenService = {
    createSession: vi.fn(),
    rotateToken: vi.fn(),
    revokeSession: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    usersService.findByEmail.mockResolvedValue(null);

    usersService.findByEmailWithCredentials.mockResolvedValue(
      mockCredentialUser,
    );

    usersService.findById.mockResolvedValue(mockUser);

    usersService.create.mockResolvedValue(mockUser);

    passwordService.hash.mockResolvedValue(passwordHash);

    passwordService.verify.mockResolvedValue(true);

    passwordService.verifyDummy.mockResolvedValue(undefined);

    roleRepository.findOneBy.mockResolvedValue({
      id: roleId,
      name: RoleName.CITIZEN,
    });

    tokenService.generateAccessToken.mockResolvedValue(accessToken);

    tokenService.getAccessTokenExpiration.mockReturnValue(900);

    refreshTokenService.createSession.mockResolvedValue(mockSession);

    refreshTokenService.rotateToken.mockResolvedValue(mockRotation);

    refreshTokenService.revokeSession.mockResolvedValue(undefined);

    module = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: PasswordService,
          useValue: passwordService,
        },
        {
          provide: getRepositoryToken(Role),
          useValue: roleRepository,
        },
        {
          provide: TokenService,
          useValue: tokenService,
        },
        {
          provide: RefreshTokenService,
          useValue: refreshTokenService,
        },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    await module.close();
  });

  describe('Registration failure isolation', () => {
    it('should not create users when email lookup fails', async () => {
      const error = new Error('User lookup failed');

      usersService.findByEmail.mockRejectedValueOnce(error);

      await expect(service.register(registrationInput)).rejects.toBe(error);

      expect(roleRepository.findOneBy).not.toHaveBeenCalled();

      expect(passwordService.hash).not.toHaveBeenCalled();

      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('should not hash passwords when role lookup fails', async () => {
      const error = new Error('Role lookup failed');

      roleRepository.findOneBy.mockRejectedValueOnce(error);

      await expect(service.register(registrationInput)).rejects.toBe(error);

      expect(passwordService.hash).not.toHaveBeenCalled();

      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('should not persist users when password hashing fails', async () => {
      const error = new Error('Password hashing failed');

      passwordService.hash.mockRejectedValueOnce(error);

      await expect(service.register(registrationInput)).rejects.toBe(error);

      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('should propagate conflicts occurring during user persistence', async () => {
      const error = new ConflictException('Email already registered');

      usersService.create.mockRejectedValueOnce(error);

      await expect(service.register(registrationInput)).rejects.toBe(error);

      expect(usersService.create).toHaveBeenCalledTimes(1);

      expect(refreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should reject privileged registration fields before persistence', async () => {
      await expect(
        service.register({
          ...registrationInput,
          roleId,
          isActive: true,
        }),
      ).rejects.toThrow();

      expect(usersService.findByEmail).not.toHaveBeenCalled();

      expect(usersService.create).not.toHaveBeenCalled();
    });
  });

  describe('Login failure isolation', () => {
    it('should not verify passwords when credential lookup fails', async () => {
      const error = new Error('Credential lookup failed');

      usersService.findByEmailWithCredentials.mockRejectedValueOnce(error);

      await expect(service.login(credentials)).rejects.toBe(error);

      expect(passwordService.verify).not.toHaveBeenCalled();

      expect(passwordService.verifyDummy).not.toHaveBeenCalled();

      expect(tokenService.generateAccessToken).not.toHaveBeenCalled();

      expect(refreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should not create a session when dummy verification fails', async () => {
      const error = new Error('Dummy password verification failed');

      usersService.findByEmailWithCredentials.mockResolvedValueOnce(null);

      passwordService.verifyDummy.mockRejectedValueOnce(error);

      await expect(service.login(credentials)).rejects.toBe(error);

      expect(tokenService.generateAccessToken).not.toHaveBeenCalled();

      expect(refreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should not issue tokens when password verification fails unexpectedly', async () => {
      const error = new Error('Password verification failed');

      passwordService.verify.mockRejectedValueOnce(error);

      await expect(service.login(credentials)).rejects.toBe(error);

      expect(tokenService.generateAccessToken).not.toHaveBeenCalled();

      expect(refreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should not create a session when access token signing fails', async () => {
      const error = new Error('JWT signing failed');

      tokenService.generateAccessToken.mockRejectedValueOnce(error);

      await expect(service.login(credentials)).rejects.toBe(error);

      expect(refreshTokenService.createSession).not.toHaveBeenCalled();
    });

    it('should not return authentication when session persistence fails', async () => {
      const error = new Error('Session persistence failed');

      refreshTokenService.createSession.mockRejectedValueOnce(error);

      await expect(service.login(credentials)).rejects.toBe(error);

      expect(tokenService.getAccessTokenExpiration).not.toHaveBeenCalled();
    });

    it('should verify the password before issuing authentication tokens', async () => {
      await service.login(credentials);

      const verificationOrder =
        passwordService.verify.mock.invocationCallOrder[0];

      const signingOrder =
        tokenService.generateAccessToken.mock.invocationCallOrder[0];

      const sessionOrder =
        refreshTokenService.createSession.mock.invocationCallOrder[0];

      expect(verificationOrder).toBeLessThan(signingOrder);

      expect(signingOrder).toBeLessThan(sessionOrder);
    });
  });

  describe('Refresh compensation security', () => {
    it('should rotate the token before retrieving the user', async () => {
      await service.refresh(rawToken);

      const rotationOrder =
        refreshTokenService.rotateToken.mock.invocationCallOrder[0];

      const lookupOrder = usersService.findById.mock.invocationCallOrder[0];

      expect(rotationOrder).toBeLessThan(lookupOrder);
    });

    it('should retrieve the current user before signing the access token', async () => {
      await service.refresh(rawToken);

      const lookupOrder = usersService.findById.mock.invocationCallOrder[0];

      const signingOrder =
        tokenService.generateAccessToken.mock.invocationCallOrder[0];

      expect(lookupOrder).toBeLessThan(signingOrder);
    });

    it('should revoke the rotated session when expiration retrieval fails', async () => {
      const error = new Error('Expiration configuration unavailable');

      tokenService.getAccessTokenExpiration.mockImplementationOnce(() => {
        throw error;
      });

      await expect(service.refresh(rawToken)).rejects.toBe(error);

      expect(refreshTokenService.revokeSession).toHaveBeenCalledExactlyOnceWith(
        rotatedToken,
      );
    });

    it('should revoke the replacement token instead of the original token on failure', async () => {
      usersService.findById.mockRejectedValueOnce(
        new NotFoundException('User not found'),
      );

      await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(refreshTokenService.revokeSession).toHaveBeenCalledExactlyOnceWith(
        rotatedToken,
      );

      expect(refreshTokenService.revokeSession).not.toHaveBeenCalledWith(
        rawToken,
      );
    });

    it('should wait for compensating revocation before rejecting authentication', async () => {
      const error = new Error('JWT signing failed');

      tokenService.generateAccessToken.mockRejectedValueOnce(error);

      let completeRevocation: () => void = () => {
        throw new Error('Revocation not initialized');
      };

      const revocation = new Promise<void>((resolve) => {
        completeRevocation = resolve;
      });

      refreshTokenService.revokeSession.mockReturnValueOnce(revocation);

      let settled = false;

      const authentication = service.refresh(rawToken);

      const assertion = expect(authentication).rejects.toBe(error);

      void authentication.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );

      try {
        await vi.waitFor(() => {
          expect(
            refreshTokenService.revokeSession,
          ).toHaveBeenCalledExactlyOnceWith(rotatedToken);
        });

        expect(settled).toBe(false);
      } finally {
        completeRevocation();
        await assertion;
      }
    });

    it('should not create a replacement family after refresh failure', async () => {
      usersService.findById.mockResolvedValueOnce({
        ...mockUser,
        isActive: false,
      });

      await expect(service.refresh(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(refreshTokenService.createSession).not.toHaveBeenCalled();

      expect(tokenService.generateAccessToken).not.toHaveBeenCalled();
    });

    it('should return the current role after refreshing a session', async () => {
      const updatedRoleId = '550e8400-e29b-41d4-a716-446655440003';

      usersService.findById.mockResolvedValueOnce({
        ...mockUser,
        roleId: updatedRoleId,
      });

      const result = await service.refresh(rawToken);

      expect(result.response.user.roleId).toBe(updatedRoleId);

      expect(result.session.familyId).toBe(familyId);
    });
  });
});
