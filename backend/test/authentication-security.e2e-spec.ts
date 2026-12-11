import { randomUUID, randomBytes } from 'node:crypto';

import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import { JwtService } from '@nestjs/jwt';

import { DataSource } from 'typeorm';

import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import request from 'supertest';

import { AppModule } from '../src/app.module.js';

import { setupApp } from '../src/config/configuration/setup-app.js';

import { TokenService } from '../src/modules/auth/services/token.service.js';

import { User } from '../src/modules/users/entities/user.entity.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Advanced Authentication Security (e2e)', () => {
  let app: INestApplication<Server>;

  let dataSource: DataSource;

  let jwtService: JwtService;

  let tokenService: TokenService;

  let safeDatabase = false;

  let userId: string;

  let validToken: string;

  const email = `${randomUUID()}@example.test`;

  const profileEndpoint = '/api/v1/auth/me';

  function profileRequest(token: string) {
    return request(app.getHttpServer())
      .get(profileEndpoint)
      .set('Authorization', `Bearer ${token}`);
  }

  function createPayload() {
    return {
      sub: userId,
      tokenType: 'access',
      jti: randomUUID(),
    };
  }

  beforeAll(async () => {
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

    jwtService = app.get(JwtService);

    tokenService = app.get(TokenService);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Advanced Security Citizen',
        email,
        password: 'SecurityTestPassword2026',
      })
      .expect(201);

    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email });

    userId = user.id;

    validToken = await tokenService.generateAccessToken(userId);
  });

  afterAll(async () => {
    try {
      if (safeDatabase && dataSource?.isInitialized) {
        await dataSource.getRepository(User).delete({
          email,
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  describe('Token transport security', () => {
    it('should accept the valid control token', async () => {
      await profileRequest(validToken).expect(200);
    });

    it('should reject access tokens supplied through query parameters', async () => {
      await request(app.getHttpServer())
        .get(profileEndpoint)
        .query({
          access_token: validToken,
        })
        .expect(401);
    });

    it('should reject access tokens supplied through cookies', async () => {
      await request(app.getHttpServer())
        .get(profileEndpoint)
        .set('Cookie', `access_token=${validToken}`)
        .expect(401);
    });

    it('should reject access tokens supplied through custom headers', async () => {
      await request(app.getHttpServer())
        .get(profileEndpoint)
        .set('X-Access-Token', validToken)
        .expect(401);
    });

    it('should reject access tokens without the Bearer scheme', async () => {
      await request(app.getHttpServer())
        .get(profileEndpoint)
        .set('Authorization', validToken)
        .expect(401);
    });

    it('should reject multiple combined Bearer tokens', async () => {
      await request(app.getHttpServer())
        .get(profileEndpoint)
        .set('Authorization', `Bearer ${validToken}, Bearer ${validToken}`)
        .expect(401);
    });

    it('should reject opaque refresh tokens as Bearer credentials', async () => {
      const refreshToken = randomBytes(64).toString('hex');

      await profileRequest(refreshToken).expect(401);
    });
  });

  describe('JWT signature and claims security', () => {
    it('should reject unsigned JWT access tokens', async () => {
      const header = Buffer.from(
        JSON.stringify({
          alg: 'none',
          typ: 'JWT',
        }),
      ).toString('base64url');

      const now = Math.floor(Date.now() / 1000);

      const payload = Buffer.from(
        JSON.stringify({
          ...createPayload(),
          iss: 'arroyo-alert-api',
          aud: 'arroyo-alert-client',
          iat: now,
          exp: now + 900,
        }),
      ).toString('base64url');

      await profileRequest(`${header}.${payload}.`).expect(401);
    });

    it('should reject tokens signed using HS384', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        algorithm: 'HS384',
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens signed using HS512', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        algorithm: 'HS512',
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens signed using a different secret', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        secret: randomBytes(64).toString('hex'),
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens issued in the future', async () => {
      const token = await jwtService.signAsync({
        ...createPayload(),
        iat: Math.floor(Date.now() / 1000) + 3600,
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens exceeding the maximum lifetime', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        expiresIn: 3600,
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens that are not yet active', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        notBefore: 60,
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens containing an invalid JWT identifier', async () => {
      const token = await jwtService.signAsync({
        ...createPayload(),
        jti: 'invalid-jwt-identifier',
      });

      await profileRequest(token).expect(401);
    });
  });

  describe('Security failure isolation', () => {
    it('should return a generic error for invalid tokens', async () => {
      const response = await profileRequest('invalid-token').expect(401);

      expect(response.body).toMatchObject({
        statusCode: 401,
        message: 'Invalid or expired access token',
      });
    });

    it('should not expose internal error information', async () => {
      const response = await profileRequest('invalid-token').expect(401);

      expect(response.body).not.toHaveProperty('stack');

      expect(response.body).not.toHaveProperty('secret');

      expect(response.body).not.toHaveProperty('passwordHash');

      expect(response.body).not.toHaveProperty('tokenHash');
    });

    it('should preserve valid authentication after invalid requests', async () => {
      await profileRequest('invalid-token').expect(401);

      await profileRequest(validToken).expect(200);
    });

    it('should preserve public endpoint availability after authentication failures', async () => {
      await profileRequest('invalid-token').expect(401);

      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    });

    it('should prevent caching authenticated profile responses', async () => {
      await profileRequest(validToken)
        .expect('Cache-Control', 'no-store')
        .expect(200);
    });
  });
});
