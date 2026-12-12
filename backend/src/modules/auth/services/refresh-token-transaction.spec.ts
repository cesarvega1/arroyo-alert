import { randomUUID } from 'node:crypto';

import { UnauthorizedException } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import type { TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@nestjs/typeorm';

import { DataSource, IsNull } from 'typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { RefreshTokenService } from './refresh-token.service.js';

import { RefreshToken } from '../entities/refresh-token.entity.js';

import { User } from '../../users/entities/user.entity.js';

import refreshTokenConfig from '../../../config/configuration/refresh-token.config.js';

describe('RefreshTokenService Transactions', () => {
  let service: RefreshTokenService;

  let module: TestingModule;

  const userId = randomUUID();

  const familyId = randomUUID();

  const tokenId = randomUUID();

  const replacementId = randomUUID();

  const rawToken = 'a'.repeat(128);

  const replacementToken = 'b'.repeat(128);

  const tokenRepository = {
    findOneBy: vi.fn(),
    create: vi.fn(),
    save: vi.fn(),
    update: vi.fn(),
  };

  const userRepository = {
    findOne: vi.fn(),
  };

  const manager = {
    getRepository: vi.fn(),
  };

  const dataSource = {
    transaction: vi.fn(),
  };

  function createStoredToken(
    overrides: Partial<RefreshToken> = {},
  ): RefreshToken {
    return Object.assign(new RefreshToken(), {
      id: tokenId,
      userId,
      familyId,
      tokenHash: service.hashToken(rawToken),
      expiresAt: new Date(Date.now() + 604800000),
      revokedAt: null,
      replacedById: null,
      createdAt: new Date(),
      ...overrides,
    });
  }

  function mockCurrentToken(token: RefreshToken): void {
    tokenRepository.findOneBy
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(token);
  }

  beforeEach(async () => {
    vi.resetAllMocks();

    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === RefreshToken) {
        return tokenRepository;
      }

      if (entity === User) {
        return userRepository;
      }

      throw new Error('Unexpected repository');
    });

    dataSource.transaction.mockImplementation(
      async (
        callback: (transactionManager: typeof manager) => Promise<unknown>,
      ) => callback(manager),
    );

    userRepository.findOne.mockResolvedValue({
      id: userId,
      isActive: true,
    });

    tokenRepository.create.mockImplementation((input: Partial<RefreshToken>) =>
      Object.assign(new RefreshToken(), input),
    );

    tokenRepository.save.mockImplementation(async (entity: RefreshToken) =>
      Object.assign(entity, {
        id: replacementId,
      }),
    );

    tokenRepository.update.mockResolvedValue({
      affected: 1,
    });

    module = await Test.createTestingModule({
      providers: [
        RefreshTokenService,
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: tokenRepository,
        },
        {
          provide: refreshTokenConfig.KEY,
          useValue: {
            expiresIn: 604800,
          },
        },
        {
          provide: DataSource,
          useValue: dataSource,
        },
      ],
    }).compile();

    service = module.get(RefreshTokenService);

    vi.spyOn(service, 'generateToken').mockReturnValue(replacementToken);
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    await module.close();
  });

  describe('Refresh token validation', () => {
    it.each([
      '',
      'invalid-token',
      'a'.repeat(127),
      'a'.repeat(129),
      'g'.repeat(128),
      'A'.repeat(128),
    ])('should reject malformed refresh token input', async (token) => {
      await expect(service.rotateToken(token)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('should reject unknown refresh tokens', async () => {
      tokenRepository.findOneBy.mockResolvedValue(null);

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.findOneBy).toHaveBeenCalledWith({
        tokenHash: service.hashToken(rawToken),
      });

      expect(userRepository.findOne).not.toHaveBeenCalled();

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });

    it('should reject tokens belonging to missing users', async () => {
      const token = createStoredToken();

      tokenRepository.findOneBy.mockResolvedValueOnce(token);

      userRepository.findOne.mockResolvedValueOnce(null);

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });

    it('should reject tokens removed before acquiring the user lock', async () => {
      tokenRepository.findOneBy
        .mockResolvedValueOnce(createStoredToken())
        .mockResolvedValueOnce(null);

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.save).not.toHaveBeenCalled();

      expect(tokenRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('Successful token rotation', () => {
    it('should rotate a valid refresh token', async () => {
      const storedToken = createStoredToken();

      mockCurrentToken(storedToken);

      const result = await service.rotateToken(rawToken);

      expect(result).toEqual({
        refreshToken: replacementToken,
        userId,
        familyId,
        expiresAt: storedToken.expiresAt,
      });
    });

    it('should execute rotation inside a transaction', async () => {
      mockCurrentToken(createStoredToken());

      await service.rotateToken(rawToken);

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);

      expect(manager.getRepository).toHaveBeenCalledWith(RefreshToken);
    });

    it('should acquire a pessimistic write lock on the user', async () => {
      mockCurrentToken(createStoredToken());

      await service.rotateToken(rawToken);

      expect(userRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: userId,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });
    });

    it('should reload the refresh token after locking its user', async () => {
      mockCurrentToken(createStoredToken());

      await service.rotateToken(rawToken);

      expect(tokenRepository.findOneBy).toHaveBeenNthCalledWith(1, {
        tokenHash: service.hashToken(rawToken),
      });

      expect(tokenRepository.findOneBy).toHaveBeenNthCalledWith(2, {
        id: tokenId,
      });
    });

    it('should revoke the previous refresh token', async () => {
      mockCurrentToken(createStoredToken());

      await service.rotateToken(rawToken);

      expect(tokenRepository.update).toHaveBeenNthCalledWith(1, tokenId, {
        revokedAt: expect.any(Date),
      });
    });

    it('should store only the replacement token hash', async () => {
      const storedToken = createStoredToken();

      mockCurrentToken(storedToken);

      await service.rotateToken(rawToken);

      expect(tokenRepository.create).toHaveBeenCalledWith({
        userId,
        familyId,
        tokenHash: service.hashToken(replacementToken),
        expiresAt: storedToken.expiresAt,
        revokedAt: null,
        replacedById: null,
      });
    });

    it('should preserve the original session expiration', async () => {
      const expiration = new Date(Date.now() + 3600000);

      mockCurrentToken(
        createStoredToken({
          expiresAt: expiration,
        }),
      );

      const result = await service.rotateToken(rawToken);

      expect(result.expiresAt).toEqual(expiration);

      expect(tokenRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          expiresAt: expiration,
        }),
      );
    });

    it('should link the revoked token to its replacement', async () => {
      mockCurrentToken(createStoredToken());

      await service.rotateToken(rawToken);

      expect(tokenRepository.update).toHaveBeenNthCalledWith(2, tokenId, {
        replacedById: replacementId,
      });
    });

    it('should not expose token hashes in the rotation result', async () => {
      mockCurrentToken(createStoredToken());

      const result = await service.rotateToken(rawToken);

      expect(result).not.toHaveProperty('tokenHash');

      expect(result).not.toHaveProperty('replacedById');
    });
  });

  describe('Replay detection and revocation', () => {
    it('should revoke the family when an already revoked token is reused', async () => {
      mockCurrentToken(
        createStoredToken({
          revokedAt: new Date(),
        }),
      );

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.update).toHaveBeenCalledWith(
        {
          familyId,
          userId,
          revokedAt: IsNull(),
        },
        {
          revokedAt: expect.any(Date),
        },
      );

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });

    it('should revoke the family when the user is inactive', async () => {
      mockCurrentToken(createStoredToken());

      userRepository.findOne.mockResolvedValue({
        id: userId,
        isActive: false,
      });

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.update).toHaveBeenCalledWith(
        {
          familyId,
          userId,
          revokedAt: IsNull(),
        },
        {
          revokedAt: expect.any(Date),
        },
      );

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });

    it('should revoke the family when the token has expired', async () => {
      mockCurrentToken(
        createStoredToken({
          expiresAt: new Date(Date.now() - 1000),
        }),
      );

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.update).toHaveBeenCalledWith(
        {
          familyId,
          userId,
          revokedAt: IsNull(),
        },
        {
          revokedAt: expect.any(Date),
        },
      );

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });

    it('should reject a token expiring at the current instant', async () => {
      const now = Date.now();

      vi.spyOn(Date, 'now').mockReturnValue(now);

      mockCurrentToken(
        createStoredToken({
          expiresAt: new Date(now),
        }),
      );

      await expect(service.rotateToken(rawToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('Session logout', () => {
    it('should revoke an existing session family', async () => {
      tokenRepository.findOneBy.mockResolvedValue(createStoredToken());

      await service.revokeSession(rawToken);

      expect(tokenRepository.update).toHaveBeenCalledWith(
        {
          familyId,
          userId,
          revokedAt: IsNull(),
        },
        {
          revokedAt: expect.any(Date),
        },
      );
    });

    it('should ignore nonexistent sessions', async () => {
      tokenRepository.findOneBy.mockResolvedValue(null);

      await expect(service.revokeSession(rawToken)).resolves.toBeUndefined();

      expect(tokenRepository.update).not.toHaveBeenCalled();
    });

    it('should ignore sessions belonging to missing users', async () => {
      tokenRepository.findOneBy.mockResolvedValue(createStoredToken());

      userRepository.findOne.mockResolvedValue(null);

      await expect(service.revokeSession(rawToken)).resolves.toBeUndefined();

      expect(tokenRepository.update).not.toHaveBeenCalled();
    });

    it('should reject malformed logout tokens before accessing the database', async () => {
      await expect(
        service.revokeSession('invalid-token'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('should acquire a user lock before revoking the session', async () => {
      tokenRepository.findOneBy.mockResolvedValue(createStoredToken());

      await service.revokeSession(rawToken);

      expect(userRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: userId,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });
    });
  });

  describe('Database failure handling', () => {
    it('should propagate transaction failures', async () => {
      const error = new Error('Transaction unavailable');

      dataSource.transaction.mockRejectedValueOnce(error);

      await expect(service.rotateToken(rawToken)).rejects.toBe(error);
    });

    it('should propagate token lookup failures', async () => {
      const error = new Error('Token lookup failed');

      tokenRepository.findOneBy.mockRejectedValueOnce(error);

      await expect(service.rotateToken(rawToken)).rejects.toBe(error);

      expect(tokenRepository.save).not.toHaveBeenCalled();
    });

    it('should propagate replacement persistence failures', async () => {
      const error = new Error('Replacement persistence failed');

      mockCurrentToken(createStoredToken());

      tokenRepository.save.mockRejectedValueOnce(error);

      await expect(service.rotateToken(rawToken)).rejects.toBe(error);

      expect(tokenRepository.update).toHaveBeenCalledTimes(1);
    });

    it('should propagate session revocation failures', async () => {
      const error = new Error('Session revocation failed');

      tokenRepository.findOneBy.mockResolvedValue(createStoredToken());

      tokenRepository.update.mockRejectedValueOnce(error);

      await expect(service.revokeSession(rawToken)).rejects.toBe(error);
    });
  });
});
