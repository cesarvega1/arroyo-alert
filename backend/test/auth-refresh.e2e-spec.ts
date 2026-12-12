import { randomUUID, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { DataSource, IsNull } from 'typeorm';

import { describe, beforeEach, afterEach, it, expect } from 'vitest';

import request from 'supertest';
import type { Response } from 'supertest';

import { AppModule } from '../src/app.module.js';

import { setupApp } from '../src/config/configuration/setup-app.js';

import { User } from '../src/modules/users/entities/user.entity.js';

import { RefreshToken } from '../src/modules/auth/entities/refresh-token.entity.js';

import { RefreshTokenService } from '../src/modules/auth/services/refresh-token.service.js';

import { TokenService } from '../src/modules/auth/services/token.service.js';

import {
  REFRESH_TOKEN_COOKIE,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from '../src/modules/auth/constants/auth-cookie.constant.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Auth Refresh and Logout (e2e)', () => {
  let app: INestApplication<Server> | undefined;

  let dataSource: DataSource;

  let refreshTokenService: RefreshTokenService;

  let tokenService: TokenService;

  let safeDatabase = false;

  const testEmails = new Set<string>();

  const registerEndpoint = '/api/v1/auth/register';
  const loginEndpoint = '/api/v1/auth/login';
  const refreshEndpoint = '/api/v1/auth/refresh';
  const logoutEndpoint = '/api/v1/auth/logout';

  const password = 'SecurePassword2026';

  beforeEach(async () => {
    safeDatabase = false;

    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Unsafe testing environment');
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();

    setupApp(app);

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
      throw new Error('Unsafe testing database connection');
    }

    safeDatabase = true;

    await seedSecurity(dataSource);

    refreshTokenService = app.get(RefreshTokenService);

    tokenService = app.get(TokenService);
  });

  afterEach(async () => {
    try {
      if (safeDatabase && dataSource?.isInitialized) {
        const repository = dataSource.getRepository(User);

        for (const email of testEmails) {
          await repository.delete({ email });
        }
      }
    } finally {
      testEmails.clear();

      safeDatabase = false;

      if (app) {
        await app.close();

        app = undefined;
      }
    }
  });

  function getServer(): Server {
    if (!app) {
      throw new Error('Application not initialized');
    }

    return app.getHttpServer();
  }

  async function registerCitizen() {
    const email = `${randomUUID()}@example.test`;

    testEmails.add(email);

    await request(getServer())
      .post(registerEndpoint)
      .send({
        fullName: 'Refresh Integration Citizen',
        email,
        password,
      })
      .expect(201);

    return {
      email,
      password,
    };
  }

  function getRefreshCookie(response: Response): string {
    const header: unknown = response.headers['set-cookie'];

    const cookies = Array.isArray(header)
      ? header.filter((value): value is string => typeof value === 'string')
      : typeof header === 'string'
        ? [header]
        : [];

    const cookie = cookies.find((value) =>
      value.startsWith(`${REFRESH_TOKEN_COOKIE}=`),
    );

    if (!cookie) {
      throw new Error('Refresh token cookie not found');
    }

    return cookie;
  }

  function getRawToken(cookie: string): string {
    const prefix = `${REFRESH_TOKEN_COOKIE}=`;

    const token = cookie.split(';')[0]?.slice(prefix.length);

    if (!token) {
      throw new Error('Refresh token not found');
    }

    return token;
  }

  function refreshRequest(rawToken: string) {
    return request(getServer())
      .post(refreshEndpoint)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${rawToken}`);
  }

  function logoutRequest(rawToken: string) {
    return request(getServer())
      .post(logoutEndpoint)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${rawToken}`);
  }

  async function loginCitizen(credentials: {
    email: string;
    password: string;
  }) {
    const response = await request(getServer())
      .post(loginEndpoint)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .send(credentials)
      .expect(200);

    const cookie = getRefreshCookie(response);

    return {
      response,
      cookie,
      rawToken: getRawToken(cookie),
    };
  }

  async function createSession() {
    const credentials = await registerCitizen();

    return loginCitizen(credentials);
  }

  async function findStoredToken(rawToken: string): Promise<RefreshToken> {
    return dataSource
      .getRepository(RefreshToken)
      .createQueryBuilder('token')
      .addSelect('token.tokenHash')
      .where('token.tokenHash = :tokenHash', {
        tokenHash: refreshTokenService.hashToken(rawToken),
      })
      .getOneOrFail();
  }

  // Refresh token rotation

  it('should refresh an authenticated session', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    expect(response.body).toEqual({
      accessToken: expect.any(String),
      tokenType: 'Bearer',
      expiresIn: expect.any(Number),
      user: session.response.body.user,
    });
  });

  it('should generate a new valid access token during refresh', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    expect(response.body.accessToken).not.toBe(
      session.response.body.accessToken,
    );

    const payload = await tokenService.verifyAccessToken(
      response.body.accessToken,
    );

    expect(payload.sub).toBe(session.response.body.user.id);

    expect(payload.tokenType).toBe('access');
  });

  it('should rotate the refresh token cookie', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    const newCookie = getRefreshCookie(response);

    const newToken = getRawToken(newCookie);

    expect(newToken).toMatch(/^[a-f0-9]{128}$/);

    expect(newToken).not.toBe(session.rawToken);

    expect(newCookie).toContain('HttpOnly');

    expect(newCookie).toContain('SameSite=Strict');

    expect(newCookie).toContain('Path=/api/v1/auth');
  });

  it('should revoke the previous token and persist its replacement', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    const newToken = getRawToken(getRefreshCookie(response));

    const previous = await findStoredToken(session.rawToken);

    const replacement = await findStoredToken(newToken);

    expect(previous.revokedAt).toBeInstanceOf(Date);

    expect(previous.replacedById).toBe(replacement.id);

    expect(replacement.familyId).toBe(previous.familyId);

    expect(replacement.revokedAt).toBeNull();

    expect(replacement.tokenHash).not.toBe(newToken);
  });

  it('should preserve the absolute session expiration', async () => {
    const session = await createSession();

    const original = await findStoredToken(session.rawToken);

    const response = await refreshRequest(session.rawToken).expect(200);

    const replacement = await findStoredToken(
      getRawToken(getRefreshCookie(response)),
    );

    expect(replacement.expiresAt).toEqual(original.expiresAt);

    expect(getRefreshCookie(response)).toContain(
      `Expires=${original.expiresAt.toUTCString()}`,
    );
  });

  it('should allow subsequent rotations using the latest token', async () => {
    const session = await createSession();

    const firstResponse = await refreshRequest(session.rawToken).expect(200);

    const firstToken = getRawToken(getRefreshCookie(firstResponse));

    const secondResponse = await refreshRequest(firstToken).expect(200);

    const secondToken = getRawToken(getRefreshCookie(secondResponse));

    expect(secondToken).not.toBe(firstToken);

    expect(secondToken).not.toBe(session.rawToken);
  });

  it('should not expose refresh token information in the JSON response', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    expect(response.body).not.toHaveProperty('refreshToken');

    expect(response.body).not.toHaveProperty('refreshTokens');

    expect(response.body).not.toHaveProperty('tokenHash');

    expect(response.body).not.toHaveProperty('familyId');

    expect(response.body).not.toHaveProperty('session');

    expect(response.body.user).not.toHaveProperty('passwordHash');
  });

  it('should set Cache-Control no-store on refresh', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  // Invalid and expired tokens

  it('should reject refresh requests without a cookie', async () => {
    await request(getServer())
      .post(refreshEndpoint)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .expect(401);
  });

  it('should reject malformed refresh tokens', async () => {
    await refreshRequest('invalid-token').expect(401);
  });

  it('should reject nonexistent refresh tokens', async () => {
    const token = randomBytes(64).toString('hex');

    await refreshRequest(token).expect(401);
  });

  it('should reject expired refresh tokens', async () => {
    const session = await createSession();

    const storedToken = await findStoredToken(session.rawToken);

    await dataSource.getRepository(RefreshToken).update(storedToken.id, {
      expiresAt: new Date(Date.now() - 1000),
    });

    await refreshRequest(session.rawToken).expect(401);

    const revokedToken = await findStoredToken(session.rawToken);

    expect(revokedToken.revokedAt).toBeInstanceOf(Date);
  });

  it('should reject inactive users and revoke their session', async () => {
    const session = await createSession();

    await dataSource.getRepository(User).update(
      {
        id: session.response.body.user.id,
      },
      {
        isActive: false,
      },
    );

    await refreshRequest(session.rawToken).expect(401);

    const storedToken = await findStoredToken(session.rawToken);

    expect(storedToken.revokedAt).toBeInstanceOf(Date);
  });

  // Replay detection

  it('should revoke the entire session family when a token is reused', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    const replacementToken = getRawToken(getRefreshCookie(response));

    await refreshRequest(session.rawToken).expect(401);

    const replacement = await findStoredToken(replacementToken);

    expect(replacement.revokedAt).toBeInstanceOf(Date);

    await refreshRequest(replacementToken).expect(401);
  });

  it('should prevent multiple successful concurrent refresh requests', async () => {
    const session = await createSession();

    const responses = await Promise.all([
      refreshRequest(session.rawToken),
      refreshRequest(session.rawToken),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);

    expect(statuses).toEqual([200, 401]);

    const storedToken = await findStoredToken(session.rawToken);

    const activeTokens = await dataSource.getRepository(RefreshToken).countBy({
      familyId: storedToken.familyId,
      revokedAt: IsNull(),
    });

    expect(activeTokens).toBe(0);
  });

  // CSRF protection

  it('should reject refresh requests without a CSRF header', async () => {
    const session = await createSession();

    await request(getServer())
      .post(refreshEndpoint)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${session.rawToken}`)
      .expect(403);

    const storedToken = await findStoredToken(session.rawToken);

    expect(storedToken.revokedAt).toBeNull();
  });

  it('should reject refresh requests with an invalid CSRF header', async () => {
    const session = await createSession();

    await request(getServer())
      .post(refreshEndpoint)
      .set(CSRF_HEADER, 'invalid')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${session.rawToken}`)
      .expect(403);

    const storedToken = await findStoredToken(session.rawToken);

    expect(storedToken.revokedAt).toBeNull();
  });

  // Logout

  it('should revoke the session during logout', async () => {
    const session = await createSession();

    const response = await logoutRequest(session.rawToken).expect(204);

    expect(response.text).toBe('');

    const storedToken = await findStoredToken(session.rawToken);

    expect(storedToken.revokedAt).toBeInstanceOf(Date);
  });

  it('should clear the refresh token cookie during logout', async () => {
    const session = await createSession();

    const response = await logoutRequest(session.rawToken).expect(204);

    const cookie = getRefreshCookie(response);

    expect(cookie).toMatch(/^refresh_token=;/);

    expect(cookie).toContain('HttpOnly');

    expect(cookie).toContain('SameSite=Strict');

    expect(cookie).toContain('Path=/api/v1/auth');

    expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('should reject refresh requests after logout', async () => {
    const session = await createSession();

    await logoutRequest(session.rawToken).expect(204);

    await refreshRequest(session.rawToken).expect(401);
  });

  it('should allow repeated logout requests', async () => {
    const session = await createSession();

    await logoutRequest(session.rawToken).expect(204);

    await logoutRequest(session.rawToken).expect(204);
  });

  it('should allow logout without a refresh token cookie', async () => {
    await request(getServer())
      .post(logoutEndpoint)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .expect(204);
  });

  it('should allow logout with a malformed refresh token', async () => {
    await logoutRequest('invalid-token').expect(204);
  });

  it('should not revoke unrelated session families during logout', async () => {
    const credentials = await registerCitizen();

    const firstSession = await loginCitizen(credentials);

    const secondSession = await loginCitizen(credentials);

    await logoutRequest(firstSession.rawToken).expect(204);

    await refreshRequest(firstSession.rawToken).expect(401);

    await refreshRequest(secondSession.rawToken).expect(200);
  });

  it('should revoke the current session when logging out with an older token', async () => {
    const session = await createSession();

    const response = await refreshRequest(session.rawToken).expect(200);

    const replacementToken = getRawToken(getRefreshCookie(response));

    await logoutRequest(session.rawToken).expect(204);

    await refreshRequest(replacementToken).expect(401);
  });

  it('should reject logout requests without a CSRF header', async () => {
    const session = await createSession();

    await request(getServer())
      .post(logoutEndpoint)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${session.rawToken}`)
      .expect(403);

    const storedToken = await findStoredToken(session.rawToken);

    expect(storedToken.revokedAt).toBeNull();
  });

  it('should reject logout requests with an invalid CSRF header', async () => {
    const session = await createSession();

    await request(getServer())
      .post(logoutEndpoint)
      .set(CSRF_HEADER, 'invalid')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${session.rawToken}`)
      .expect(403);

    const storedToken = await findStoredToken(session.rawToken);

    expect(storedToken.revokedAt).toBeNull();
  });

  it('should set Cache-Control no-store during logout', async () => {
    const session = await createSession();

    const response = await logoutRequest(session.rawToken).expect(204);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  // Rate limiting

  it('should rate limit excessive refresh requests', async () => {
    const invalidToken = randomBytes(64).toString('hex');

    for (let attempt = 0; attempt < 5; attempt++) {
      await refreshRequest(invalidToken).expect(401);
    }

    await refreshRequest(invalidToken).expect(429);
  });

  describe('Advanced session security', () => {
    it('should assign independent token families to separate logins', async () => {
      const credentials = await registerCitizen();

      const firstSession = await loginCitizen(credentials);
      const secondSession = await loginCitizen(credentials);

      const firstToken = await findStoredToken(firstSession.rawToken);

      const secondToken = await findStoredToken(secondSession.rawToken);

      expect(firstToken.userId).toBe(secondToken.userId);

      expect(firstToken.familyId).not.toBe(secondToken.familyId);

      expect(firstToken.revokedAt).toBeNull();
      expect(secondToken.revokedAt).toBeNull();

      expect(firstSession.rawToken).not.toBe(secondSession.rawToken);
    });

    it('should isolate replay detection from unrelated sessions', async () => {
      const credentials = await registerCitizen();

      const firstSession = await loginCitizen(credentials);
      const secondSession = await loginCitizen(credentials);

      const rotation = await refreshRequest(firstSession.rawToken).expect(200);

      const replacementToken = getRawToken(getRefreshCookie(rotation));

      await refreshRequest(firstSession.rawToken).expect(401);

      await refreshRequest(replacementToken).expect(401);

      const secondToken = await findStoredToken(secondSession.rawToken);

      expect(secondToken.revokedAt).toBeNull();

      await refreshRequest(secondSession.rawToken).expect(200);
    });

    it('should allow independent sessions to rotate concurrently', async () => {
      const credentials = await registerCitizen();

      const firstSession = await loginCitizen(credentials);
      const secondSession = await loginCitizen(credentials);

      const responses = await Promise.all([
        refreshRequest(firstSession.rawToken),
        refreshRequest(secondSession.rawToken),
      ]);

      expect(responses.map((response) => response.status)).toEqual([200, 200]);

      const firstReplacement = await findStoredToken(
        getRawToken(getRefreshCookie(responses[0])),
      );

      const secondReplacement = await findStoredToken(
        getRawToken(getRefreshCookie(responses[1])),
      );

      expect(firstReplacement.familyId).not.toBe(secondReplacement.familyId);

      expect(firstReplacement.revokedAt).toBeNull();
      expect(secondReplacement.revokedAt).toBeNull();
    });

    it('should revoke every active descendant when the oldest token is replayed', async () => {
      const session = await createSession();

      let currentToken = session.rawToken;

      for (let rotation = 0; rotation < 3; rotation++) {
        const response = await refreshRequest(currentToken).expect(200);

        currentToken = getRawToken(getRefreshCookie(response));
      }

      await refreshRequest(session.rawToken).expect(401);

      const original = await findStoredToken(session.rawToken);

      const activeTokens = await dataSource
        .getRepository(RefreshToken)
        .countBy({
          familyId: original.familyId,
          revokedAt: IsNull(),
        });

      expect(activeTokens).toBe(0);

      await refreshRequest(currentToken).expect(401);
    });

    it('should preserve sessions belonging to unrelated users', async () => {
      const firstSession = await createSession();
      const secondSession = await createSession();

      const firstToken = await findStoredToken(firstSession.rawToken);

      const secondToken = await findStoredToken(secondSession.rawToken);

      expect(firstToken.userId).not.toBe(secondToken.userId);

      await logoutRequest(firstSession.rawToken).expect(204);

      await refreshRequest(firstSession.rawToken).expect(401);

      await refreshRequest(secondSession.rawToken).expect(200);
    });

    it('should preserve existing sessions after an unknown token is submitted', async () => {
      const session = await createSession();

      const unknownToken = randomBytes(64).toString('hex');

      await refreshRequest(unknownToken).expect(401);

      const storedToken = await findStoredToken(session.rawToken);

      expect(storedToken.revokedAt).toBeNull();

      await refreshRequest(session.rawToken).expect(200);
    });

    it('should preserve access token validity immediately after logout', async () => {
      const session = await createSession();

      const body = session.response.body as {
        accessToken: string;
      };

      await logoutRequest(session.rawToken).expect(204);

      await request(getServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);

      await refreshRequest(session.rawToken).expect(401);
    });

    it('should reject existing access tokens after account deactivation', async () => {
      const session = await createSession();

      const body = session.response.body as {
        accessToken: string;
      };

      const storedToken = await findStoredToken(session.rawToken);

      await dataSource.getRepository(User).update(
        {
          id: storedToken.userId,
        },
        {
          isActive: false,
        },
      );

      await request(getServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(401);

      await refreshRequest(session.rawToken).expect(401);

      const revokedToken = await findStoredToken(session.rawToken);

      expect(revokedToken.revokedAt).toBeInstanceOf(Date);
    });
  });

  it('should rate limit excessive logout requests', async () => {
    const invalidToken = randomBytes(64).toString('hex');

    for (let attempt = 0; attempt < 5; attempt++) {
      await logoutRequest(invalidToken).expect(204);
    }

    await logoutRequest(invalidToken).expect(429);
  });
});
