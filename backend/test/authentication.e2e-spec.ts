import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import { JwtService } from '@nestjs/jwt';

import { DataSource } from 'typeorm';

import { describe, beforeEach, afterEach, it, expect } from 'vitest';

import request from 'supertest';

import { AppModule } from '../src/app.module.js';

import { setupApp } from '../src/config/configuration/setup-app.js';

import { User } from '../src/modules/users/entities/user.entity.js';

import { Role } from '../src/modules/roles/entities/role.entity.js';

import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';

import { TokenService } from '../src/modules/auth/services/token.service.js';

import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from '../src/modules/auth/constants/auth-cookie.constant.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

interface LoginBody {
  accessToken: string;

  user: {
    id: string;
    roleId: string;
    fullName: string;
    email: string;
    isActive: boolean;
  };
}

describe('Authentication Guards (e2e)', () => {
  let app: INestApplication<Server> | undefined;

  let dataSource: DataSource;

  let tokenService: TokenService;

  let jwtService: JwtService;

  let safeDatabase = false;

  const testEmails = new Set<string>();

  const registerEndpoint = '/api/v1/auth/register';

  const loginEndpoint = '/api/v1/auth/login';

  const profileEndpoint = '/api/v1/auth/me';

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

    tokenService = app.get(TokenService);

    jwtService = app.get(JwtService);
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
        fullName: 'Authentication Integration Citizen',
        email,
        password,
      })
      .expect(201);

    return {
      email,
      password,
    };
  }

  async function authenticateCitizen(): Promise<LoginBody> {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .set(CSRF_HEADER, CSRF_HEADER_VALUE)
      .send(credentials)
      .expect(200);

    return response.body as LoginBody;
  }

  function profileRequest(accessToken: string) {
    return request(getServer())
      .get(profileEndpoint)
      .set('Authorization', `Bearer ${accessToken}`);
  }

  describe('Public routes', () => {
    it('should allow API information without authentication', async () => {
      await request(getServer()).get('/api/v1').expect(200);
    });

    it('should allow health checks without authentication', async () => {
      await request(getServer()).get('/api/v1/health').expect(200);
    });

    it('should allow citizen registration without authentication', async () => {
      await registerCitizen();
    });

    it('should allow login without an access token', async () => {
      const session = await authenticateCitizen();

      expect(session.accessToken).toBeTypeOf('string');
    });

    it('should ignore invalid access tokens on public routes', async () => {
      await request(getServer())
        .get('/api/v1/health')
        .set('Authorization', 'Bearer invalid-token')
        .expect(200);
    });
  });

  describe('Protected routes', () => {
    it('should reject requests without an access token', async () => {
      const response = await request(getServer())
        .get(profileEndpoint)
        .expect(401);

      expect(response.body).toMatchObject({
        statusCode: 401,
        message: 'Missing or invalid access token',
      });
    });

    it('should reject unsupported authentication schemes', async () => {
      await request(getServer())
        .get(profileEndpoint)
        .set('Authorization', 'Basic credentials')
        .expect(401);
    });

    it('should reject malformed Bearer headers', async () => {
      await request(getServer())
        .get(profileEndpoint)
        .set('Authorization', 'Bearer token extra')
        .expect(401);
    });

    it('should reject invalid access tokens', async () => {
      await profileRequest('invalid-token').expect(401);
    });

    it('should reject access tokens with modified signatures', async () => {
      const session = await authenticateCitizen();

      const segments = session.accessToken.split('.');

      const signature = segments[2];

      if (segments.length !== 3 || !signature) {
        throw new Error('Invalid JWT test fixture');
      }

      const replacement = signature[0] === 'A' ? 'B' : 'A';

      segments[2] = replacement + signature.slice(1);

      const modifiedToken = segments.join('.');

      await profileRequest(modifiedToken).expect(401);
    });

    it('should reject expired access tokens', async () => {
      const session = await authenticateCitizen();

      const expiredToken = await jwtService.signAsync(
        {
          sub: session.user.id,
          tokenType: 'access',
          jti: randomUUID(),
          iat: Math.floor(Date.now() / 1000) - 120,
        },
        {
          expiresIn: 60,
        },
      );

      await profileRequest(expiredToken).expect(401);
    });

    it('should reject access tokens with an invalid issuer', async () => {
      const session = await authenticateCitizen();

      const token = await jwtService.signAsync(
        {
          sub: session.user.id,
          tokenType: 'access',
          jti: randomUUID(),
        },
        {
          issuer: 'invalid-issuer',
        },
      );

      await profileRequest(token).expect(401);
    });

    it('should reject access tokens with an invalid audience', async () => {
      const session = await authenticateCitizen();

      const token = await jwtService.signAsync(
        {
          sub: session.user.id,
          tokenType: 'access',
          jti: randomUUID(),
        },
        {
          audience: 'invalid-audience',
        },
      );

      await profileRequest(token).expect(401);
    });

    it('should reject tokens with an invalid token type', async () => {
      const session = await authenticateCitizen();

      const token = await jwtService.signAsync({
        sub: session.user.id,
        tokenType: 'refresh',
        jti: randomUUID(),
      });

      await profileRequest(token).expect(401);
    });

    it('should reject tokens without a valid subject', async () => {
      const token = await jwtService.signAsync({
        sub: 'invalid-user-id',
        tokenType: 'access',
        jti: randomUUID(),
      });

      await profileRequest(token).expect(401);
    });
  });

  describe('Authenticated users', () => {
    it('should allow access with a valid access token', async () => {
      const session = await authenticateCitizen();

      await profileRequest(session.accessToken).expect(200);
    });

    it('should return the authenticated user information', async () => {
      const session = await authenticateCitizen();

      const response = await profileRequest(session.accessToken).expect(200);

      expect(response.body).toEqual({
        id: session.user.id,
        roleId: session.user.roleId,
        fullName: session.user.fullName,
        email: session.user.email,
        isActive: true,
      });
    });

    it('should not expose sensitive user information', async () => {
      const session = await authenticateCitizen();

      const response = await profileRequest(session.accessToken).expect(200);

      expect(response.body).not.toHaveProperty('passwordHash');

      expect(response.body).not.toHaveProperty('refreshTokens');

      expect(response.body).not.toHaveProperty('accessToken');
    });

    it('should prevent caching authenticated user information', async () => {
      const session = await authenticateCitizen();

      const response = await profileRequest(session.accessToken).expect(200);

      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('should reject access tokens belonging to nonexistent users', async () => {
      const accessToken = await tokenService.generateAccessToken(randomUUID());

      await profileRequest(accessToken).expect(401);
    });

    it('should reject users deleted after authentication', async () => {
      const session = await authenticateCitizen();

      await dataSource.getRepository(User).delete({
        id: session.user.id,
      });

      await profileRequest(session.accessToken).expect(401);
    });

    it('should reject users deactivated after authentication', async () => {
      const session = await authenticateCitizen();

      await dataSource.getRepository(User).update(
        {
          id: session.user.id,
        },
        {
          isActive: false,
        },
      );

      await profileRequest(session.accessToken).expect(401);
    });

    it('should return updated user information from the database', async () => {
      const session = await authenticateCitizen();

      const fullName = 'Updated Integration Citizen';

      await dataSource.getRepository(User).update(
        {
          id: session.user.id,
        },
        {
          fullName,
        },
      );

      const response = await profileRequest(session.accessToken).expect(200);

      expect(response.body).toMatchObject({
        id: session.user.id,
        fullName,
      });
    });

    it('should return the current user role from the database', async () => {
      const session = await authenticateCitizen();

      const moderatorRole = await dataSource
        .getRepository(Role)
        .findOneByOrFail({
          name: RoleName.MODERATOR,
        });

      await dataSource.getRepository(User).update(
        {
          id: session.user.id,
        },
        {
          roleId: moderatorRole.id,
        },
      );

      const response = await profileRequest(session.accessToken).expect(200);

      expect(response.body).toMatchObject({
        id: session.user.id,
        roleId: moderatorRole.id,
      });

      expect(response.body.roleId).not.toBe(session.user.roleId);
    });

    it('should preserve isolation between authenticated users', async () => {
      const firstSession = await authenticateCitizen();

      const secondSession = await authenticateCitizen();

      const firstResponse = await profileRequest(
        firstSession.accessToken,
      ).expect(200);

      const secondResponse = await profileRequest(
        secondSession.accessToken,
      ).expect(200);

      expect(firstResponse.body.id).toBe(firstSession.user.id);

      expect(secondResponse.body.id).toBe(secondSession.user.id);

      expect(firstResponse.body.id).not.toBe(secondResponse.body.id);
    });
  });
});
