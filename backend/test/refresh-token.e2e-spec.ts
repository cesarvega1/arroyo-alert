import { randomUUID, randomBytes } from 'node:crypto';

import { UnauthorizedException } from '@nestjs/common';

import type { INestApplication } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import { DataSource, IsNull } from 'typeorm';

import {
  describe,
  beforeAll,
  afterAll,
  afterEach,
  it,
  expect,
  vi,
} from 'vitest';

import { AppModule } from '../src/app.module.js';

import { User } from '../src/modules/users/entities/user.entity.js';

import { Role } from '../src/modules/roles/entities/role.entity.js';

import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';

import { RefreshToken } from '../src/modules/auth/entities/refresh-token.entity.js';

import { RefreshTokenService } from '../src/modules/auth/services/refresh-token.service.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Refresh Token Security (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let service: RefreshTokenService;

  let safeDatabase = false;

  const testUserIds = new Set<string>();

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Unsafe testing environment');
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();

    await app.init();

    dataSource = app.get(DataSource);

    const rows: {
      database: string;
      username: string;
    }[] = await dataSource.query(
      'SELECT current_database() AS database, current_user AS username',
    );

    if (
      rows[0]?.database !== 'arroyo_alert_test' ||
      rows[0]?.username !== 'arroyo_test'
    ) {
      await app.close();

      throw new Error('Unsafe testing database connection');
    }

    safeDatabase = true;

    await seedSecurity(dataSource);

    service = app.get(RefreshTokenService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    if (safeDatabase && dataSource?.isInitialized) {
      const repository = dataSource.getRepository(User);

      for (const userId of testUserIds) {
        await repository.delete(userId);
      }
    }

    testUserIds.clear();
  });

  afterAll(async () => {
    if (app && dataSource?.isInitialized) {
      await app.close();
    }
  });

  async function createUser(): Promise<User> {
    const role = await dataSource.getRepository(Role).findOneByOrFail({
      name: RoleName.CITIZEN,
    });

    const repository = dataSource.getRepository(User);

    const user = await repository.save(
      repository.create({
        roleId: role.id,
        fullName: 'Refresh Token Test User',
        email: `${randomUUID()}@example.test`,
        passwordHash: 'integration-test-only-hash',
        isActive: true,
      }),
    );

    testUserIds.add(user.id);

    return user;
  }

  async function findToken(rawToken: string): Promise<RefreshToken> {
    return dataSource
      .getRepository(RefreshToken)
      .createQueryBuilder('token')
      .addSelect('token.tokenHash')
      .where('token.tokenHash = :tokenHash', {
        tokenHash: service.hashToken(rawToken),
      })
      .getOneOrFail();
  }

  // Session creation

  it('should persist the refresh token hash instead of the raw token', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    const storedToken = await findToken(session.refreshToken);

    expect(storedToken.userId).toBe(user.id);

    expect(storedToken.familyId).toBe(session.familyId);

    expect(storedToken.tokenHash).toBe(service.hashToken(session.refreshToken));

    expect(storedToken.tokenHash).not.toBe(session.refreshToken);

    expect(storedToken.revokedAt).toBeNull();
  });

  // Token rotation

  it('should rotate a valid refresh token', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    const rotated = await service.rotateToken(session.refreshToken);

    const previous = await findToken(session.refreshToken);

    const replacement = await findToken(rotated.refreshToken);

    expect(rotated.refreshToken).not.toBe(session.refreshToken);

    expect(rotated.userId).toBe(user.id);

    expect(rotated.familyId).toBe(session.familyId);

    expect(previous.revokedAt).toBeInstanceOf(Date);

    expect(previous.replacedById).toBe(replacement.id);

    expect(replacement.revokedAt).toBeNull();
  });

  it('should preserve the original session expiration', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    const rotated = await service.rotateToken(session.refreshToken);

    expect(rotated.expiresAt).toEqual(session.expiresAt);
  });

  // Invalid tokens

  it('should reject nonexistent refresh tokens', async () => {
    const token = randomBytes(64).toString('hex');

    await expect(service.rotateToken(token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject malformed refresh tokens', async () => {
    await expect(service.rotateToken('invalid-refresh-token')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject expired refresh tokens', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    const storedToken = await findToken(session.refreshToken);

    await dataSource.getRepository(RefreshToken).update(storedToken.id, {
      expiresAt: new Date(Date.now() - 1000),
    });

    await expect(service.rotateToken(session.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );

    const revoked = await findToken(session.refreshToken);

    expect(revoked.revokedAt).toBeInstanceOf(Date);
  });

  // Replay detection

  it('should revoke the entire family when a refresh token is reused', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    const rotated = await service.rotateToken(session.refreshToken);

    await expect(service.rotateToken(session.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );

    const activeTokens = await dataSource.getRepository(RefreshToken).countBy({
      familyId: session.familyId,
      revokedAt: IsNull(),
    });

    expect(activeTokens).toBe(0);

    await expect(service.rotateToken(rotated.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should revoke the session of an inactive user', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    await dataSource.getRepository(User).update(user.id, {
      isActive: false,
    });

    await expect(service.rotateToken(session.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );

    const storedToken = await findToken(session.refreshToken);

    expect(storedToken.revokedAt).toBeInstanceOf(Date);
  });

  // Logout

  it('should revoke a refresh token session', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    await service.revokeSession(session.refreshToken);

    const token = await findToken(session.refreshToken);

    expect(token.revokedAt).toBeInstanceOf(Date);

    await expect(service.rotateToken(session.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should allow repeated logout requests', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    await service.revokeSession(session.refreshToken);

    await expect(
      service.revokeSession(session.refreshToken),
    ).resolves.toBeUndefined();
  });

  it('should not revoke unrelated session families', async () => {
    const user = await createUser();

    const firstSession = await service.createSession(user.id);

    const secondSession = await service.createSession(user.id);

    await service.revokeSession(firstSession.refreshToken);

    const secondToken = await findToken(secondSession.refreshToken);

    expect(secondToken.revokedAt).toBeNull();

    await expect(
      service.rotateToken(secondSession.refreshToken),
    ).resolves.toMatchObject({
      userId: user.id,
      familyId: secondSession.familyId,
    });
  });

  // Concurrent rotation

  it('should prevent multiple successful concurrent rotations', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    const results = await Promise.allSettled([
      service.rotateToken(session.refreshToken),
      service.rotateToken(session.refreshToken),
    ]);

    const successful = results.filter(
      (result) => result.status === 'fulfilled',
    );

    const rejected = results.filter((result) => result.status === 'rejected');

    expect(successful).toHaveLength(1);

    expect(rejected).toHaveLength(1);

    expect(rejected[0]).toMatchObject({
      status: 'rejected',
      reason: expect.any(UnauthorizedException),
    });

    const activeTokens = await dataSource.getRepository(RefreshToken).countBy({
      familyId: session.familyId,
      revokedAt: IsNull(),
    });

    // Replay detection revokes the replacement as well.
    expect(activeTokens).toBe(0);
  });

  // Transaction rollback

  it('should roll back rotation when replacement persistence fails', async () => {
    const user = await createUser();

    const session = await service.createSession(user.id);

    vi.spyOn(service, 'generateToken').mockReturnValueOnce(
      session.refreshToken,
    );

    await expect(
      service.rotateToken(session.refreshToken),
    ).rejects.toMatchObject({
      driverError: {
        code: '23505',
        constraint: 'UQ_refresh_tokens_token_hash',
      },
    });

    const originalToken = await findToken(session.refreshToken);

    expect(originalToken.revokedAt).toBeNull();

    expect(originalToken.replacedById).toBeNull();

    const tokens = await dataSource.getRepository(RefreshToken).countBy({
      familyId: session.familyId,
    });

    expect(tokens).toBe(1);
  });
});
