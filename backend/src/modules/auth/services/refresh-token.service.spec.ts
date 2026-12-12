import { randomUUID, createHash } from 'node:crypto';

import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { getRepositoryToken } from '@nestjs/typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import type { TestingModule } from '@nestjs/testing';

import { RefreshTokenService } from './refresh-token.service.js';

import { RefreshToken } from '../entities/refresh-token.entity.js';

import refreshTokenConfig from '../../../config/configuration/refresh-token.config.js';

describe('RefreshTokenService', () => {
  let service: RefreshTokenService;
  let module: TestingModule;

  const userId = randomUUID();

  const expiresIn = 604800;

  const repository = {
    create: vi.fn(),
    save: vi.fn(),
  };

  const dataSource = {
    transaction: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();

    repository.create.mockImplementation((input: Partial<RefreshToken>) =>
      Object.assign(new RefreshToken(), input),
    );

    repository.save.mockImplementation(async (entity: RefreshToken) => entity);

    module = await Test.createTestingModule({
      providers: [
        RefreshTokenService,
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: repository,
        },
        {
          provide: refreshTokenConfig.KEY,
          useValue: { expiresIn },
        },
        {
          provide: DataSource,
          useValue: dataSource,
        },
      ],
    }).compile();

    service = module.get(RefreshTokenService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    await module.close();
  });

  describe('Token generation', () => {
    it('should be defined', () => {
      expect(service).toBeDefined();
    });

    it('should generate a refresh token', () => {
      expect(typeof service.generateToken()).toBe('string');
    });

    it('should generate 128 hexadecimal characters', () => {
      expect(service.generateToken()).toMatch(/^[a-f0-9]{128}$/);
    });

    it('should generate different tokens', () => {
      expect(service.generateToken()).not.toBe(service.generateToken());
    });

    it('should generate unique tokens across multiple requests', () => {
      const tokens = new Set(
        Array.from({ length: 100 }, () => service.generateToken()),
      );

      expect(tokens.size).toBe(100);
    });
  });

  describe('Token hashing', () => {
    it('should generate a SHA-256 hash', () => {
      const token = service.generateToken();

      expect(service.hashToken(token)).toBe(
        createHash('sha256').update(token, 'utf8').digest('hex'),
      );
    });

    it('should generate a 64-character hexadecimal hash', () => {
      expect(service.hashToken(service.generateToken())).toMatch(
        /^[a-f0-9]{64}$/,
      );
    });

    it('should generate the same hash for the same token', () => {
      const token = service.generateToken();

      expect(service.hashToken(token)).toBe(service.hashToken(token));
    });

    it('should generate different hashes for different tokens', () => {
      const firstToken = service.generateToken();
      const secondToken = service.generateToken();

      expect(service.hashToken(firstToken)).not.toBe(
        service.hashToken(secondToken),
      );
    });

    it('should not return the original token as its hash', () => {
      const token = service.generateToken();

      expect(service.hashToken(token)).not.toBe(token);
    });
  });

  describe('Token expiration', () => {
    it('should calculate expiration using the configured duration', () => {
      const now = Date.now();

      vi.spyOn(Date, 'now').mockReturnValue(now);

      const expiration = service.getExpirationDate();

      expect(expiration.getTime()).toBe(now + expiresIn * 1000);
    });

    it('should return an expiration date in the future', () => {
      expect(service.getExpirationDate().getTime()).toBeGreaterThan(Date.now());
    });
  });

  describe('Session creation', () => {
    it('should create a refresh token session', async () => {
      const result = await service.createSession(userId);

      expect(result.refreshToken).toMatch(/^[a-f0-9]{128}$/);

      expect(result.expiresAt).toBeInstanceOf(Date);

      expect(result.familyId).toMatch(/^[0-9a-f-]{36}$/i);
    });

    it('should persist the token hash instead of the original token', async () => {
      const result = await service.createSession(userId);

      expect(repository.create).toHaveBeenCalledWith({
        userId,
        familyId: result.familyId,
        tokenHash: service.hashToken(result.refreshToken),
        expiresAt: result.expiresAt,
        revokedAt: null,
        replacedById: null,
      });
    });

    it('should persist the refresh token entity', async () => {
      await service.createSession(userId);

      expect(repository.save).toHaveBeenCalledTimes(1);
    });

    it('should generate independent session families', async () => {
      const first = await service.createSession(userId);

      const second = await service.createSession(userId);

      expect(first.familyId).not.toBe(second.familyId);
    });

    it('should generate independent refresh tokens', async () => {
      const first = await service.createSession(userId);

      const second = await service.createSession(userId);

      expect(first.refreshToken).not.toBe(second.refreshToken);
    });

    it('should not expose the stored token hash', async () => {
      const result = await service.createSession(userId);

      expect(result).not.toHaveProperty('tokenHash');
    });

    it('should reject invalid user identifiers', async () => {
      await expect(service.createSession('invalid-user-id')).rejects.toThrow();

      expect(repository.save).not.toHaveBeenCalled();
    });

    it('should propagate database persistence errors', async () => {
      const error = new Error('Database unavailable');

      repository.save.mockRejectedValueOnce(error);

      await expect(service.createSession(userId)).rejects.toBe(error);
    });
  });
});
