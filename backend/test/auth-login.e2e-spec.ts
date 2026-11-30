import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { DataSource } from 'typeorm';

import { describe, beforeEach, afterEach, it, expect } from 'vitest';

import request from 'supertest';

import { AppModule } from '../src/app.module.js';

import { setupApp } from '../src/config/configuration/setup-app.js';
import jwtConfig from '../src/config/configuration/jwt.config.js';

import { User } from '../src/modules/users/entities/user.entity.js';

import { UsersService } from '../src/modules/users/users.service.js';

import { PasswordService } from '../src/modules/auth/services/password.service.js';

import { TokenService } from '../src/modules/auth/services/token.service.js';
import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Auth Login (e2e)', () => {
  let app: INestApplication<Server> | undefined;
  let dataSource: DataSource;
  let usersService: UsersService;
  let passwordService: PasswordService;
  let tokenService: TokenService;
  let jwtConfiguration: ConfigType<typeof jwtConfig>;

  let safeDatabase = false;

  const loginEndpoint = '/api/v1/auth/login';

  const registerEndpoint = '/api/v1/auth/register';

  const password = 'SecurePassword2026';

  const testEmails = new Set<string>();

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

    usersService = app.get(UsersService);

    passwordService = app.get(PasswordService);

    tokenService = app.get(TokenService);

    jwtConfiguration = app.get<ConfigType<typeof jwtConfig>>(jwtConfig.KEY);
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

  function generateEmail(): string {
    const email = `${randomUUID()}@example.test`;

    testEmails.add(email);

    return email;
  }

  async function registerCitizen() {
    const email = generateEmail();

    const input = {
      fullName: 'Integration Test Citizen',
      email,
      password,
    };

    await request(getServer()).post(registerEndpoint).send(input).expect(201);

    return {
      email,
      password,
    };
  }

  it('should authenticate a citizen with valid credentials', async () => {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(200);

    expect(response.body).toEqual({
      accessToken: expect.any(String),
      tokenType: 'Bearer',
      expiresIn: jwtConfiguration.accessExpiresIn,
      user: {
        id: expect.any(String),
        roleId: expect.any(String),
        fullName: 'Integration Test Citizen',
        email: credentials.email,
        isActive: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    });

    const payload = await tokenService.verifyAccessToken(
      response.body.accessToken,
    );

    expect(payload.sub).toBe(response.body.user.id);
    expect(payload.tokenType).toBe('access');
    expect(payload.exp - payload.iat).toBe(jwtConfiguration.accessExpiresIn);
    expect(payload.jti).toMatch(/^[0-9a-f-]{36}$/i);
    expect(payload.iss).toBe(jwtConfiguration.issuer);
    expect(payload.aud).toBe(jwtConfiguration.audience);
  });

  it('should normalize email addresses during login', async () => {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        email: `  ${credentials.email.toUpperCase()}  `,
      })
      .expect(200);

    expect(response.body.user).toHaveProperty('email', credentials.email);
  });

  it('should reject incorrect passwords', async () => {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        password: 'IncorrectPassword2026',
      })
      .expect(401);

    expect(response.body).toHaveProperty('message', 'Invalid credentials');
  });

  it('should reject nonexistent users', async () => {
    const response = await request(getServer())
      .post(loginEndpoint)
      .send({
        email: generateEmail(),
        password,
      })
      .expect(401);

    expect(response.body).toHaveProperty('message', 'Invalid credentials');
  });

  it('should reject inactive users with valid credentials', async () => {
    const credentials = await registerCitizen();

    await dataSource.getRepository(User).update(
      {
        email: credentials.email,
      },
      {
        isActive: false,
      },
    );

    const response = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(401);

    expect(response.body).toHaveProperty('message', 'Invalid credentials');
  });

  it('should return identical responses for authentication failures', async () => {
    const credentials = await registerCitizen();

    const wrongPasswordResponse = await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        password: 'IncorrectPassword2026',
      })
      .expect(401);

    const nonexistentUserResponse = await request(getServer())
      .post(loginEndpoint)
      .send({
        email: generateEmail(),
        password,
      })
      .expect(401);

    await dataSource.getRepository(User).update(
      {
        email: credentials.email,
      },
      {
        isActive: false,
      },
    );

    const inactiveUserResponse = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(401);

    expect(wrongPasswordResponse.body).toEqual(nonexistentUserResponse.body);

    expect(inactiveUserResponse.body).toEqual(nonexistentUserResponse.body);
  });

  it('should not expose sensitive authentication fields', async () => {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(200);

    expect(response.body).not.toHaveProperty('password');

    expect(response.body).not.toHaveProperty('passwordHash');

    expect(response.body).not.toHaveProperty('refreshTokens');

    expect(response.body).not.toHaveProperty('refreshToken');

    expect(response.body.user).not.toHaveProperty('password');

    expect(response.body.user).not.toHaveProperty('passwordHash');

    expect(response.body.user).not.toHaveProperty('refreshTokens');
  });

  it('should reject invalid email addresses', async () => {
    await request(getServer())
      .post(loginEndpoint)
      .send({
        email: 'invalid-email',
        password,
      })
      .expect(400);
  });

  it('should reject empty passwords', async () => {
    await request(getServer())
      .post(loginEndpoint)
      .send({
        email: generateEmail(),
        password: '',
      })
      .expect(400);
  });

  it('should reject missing credentials', async () => {
    await request(getServer()).post(loginEndpoint).send({}).expect(400);
  });

  it('should reject passwords longer than 128 characters', async () => {
    await request(getServer())
      .post(loginEndpoint)
      .send({
        email: generateEmail(),
        password: 'A'.repeat(129),
      })
      .expect(400);
  });

  it('should reject unauthorized role assignments', async () => {
    const credentials = await registerCitizen();

    await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        role: 'ADMIN',
      })
      .expect(400);
  });

  it('should reject client-provided password hashes', async () => {
    const credentials = await registerCitizen();

    await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        passwordHash: 'client-provided-hash',
      })
      .expect(400);
  });

  it('should reject client-provided account status fields', async () => {
    const credentials = await registerCitizen();

    await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        isActive: true,
      })
      .expect(400);
  });

  it('should retrieve the real password hash only for credential queries', async () => {
    const credentials = await registerCitizen();

    const user = await usersService.findByEmailWithCredentials(
      credentials.email,
    );

    expect(user).not.toBeNull();

    if (!user) {
      throw new Error('Registered user not found');
    }

    expect(user.passwordHash).toMatch(/^\$argon2id\$/);

    expect(user.passwordHash).not.toBe(password);

    expect(await passwordService.verify(password, user.passwordHash)).toBe(
      true,
    );

    const regularUser = await usersService.findByEmail(credentials.email);

    expect(regularUser).not.toBeNull();

    expect(regularUser).not.toHaveProperty('passwordHash');

    const databaseUser = await dataSource.getRepository(User).findOneByOrFail({
      email: credentials.email,
    });

    expect(databaseUser.passwordHash).toBeUndefined();
  });

  it('should block the sixth failed login request with HTTP 429', async () => {
    const credentials = await registerCitizen();

    for (let attempt = 0; attempt < 5; attempt++) {
      await request(getServer())
        .post(loginEndpoint)
        .send({
          ...credentials,
          password: 'IncorrectPassword2026',
        })
        .expect(401);
    }

    await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(429);
  });

  it('should count successful login requests towards the rate limit', async () => {
    const credentials = await registerCitizen();

    for (let attempt = 0; attempt < 5; attempt++) {
      await request(getServer())
        .post(loginEndpoint)
        .send(credentials)
        .expect(200);
    }

    await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(429);
  });

  it('should count invalid requests towards the rate limit', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(getServer()).post(loginEndpoint).send({}).expect(400);
    }

    await request(getServer()).post(loginEndpoint).send({}).expect(429);
  });

  it('should generate different access tokens in consecutive logins', async () => {
    const credentials = await registerCitizen();

    const firstResponse = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(200);

    const secondResponse = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(200);

    expect(secondResponse.body.accessToken).not.toBe(
      firstResponse.body.accessToken,
    );

    const firstPayload = await tokenService.verifyAccessToken(
      firstResponse.body.accessToken,
    );

    const secondPayload = await tokenService.verifyAccessToken(
      secondResponse.body.accessToken,
    );

    expect(secondPayload.jti).not.toBe(firstPayload.jti);
  });

  it('should set Cache-Control no-store on successful login', async () => {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('should not return an access token for incorrect credentials', async () => {
    const credentials = await registerCitizen();

    const response = await request(getServer())
      .post(loginEndpoint)
      .send({
        ...credentials,
        password: 'IncorrectPassword2026',
      })
      .expect(401);

    expect(response.body).not.toHaveProperty('accessToken');
  });

  it('should not return an access token for inactive users', async () => {
    const credentials = await registerCitizen();

    await dataSource
      .getRepository(User)
      .update({ email: credentials.email }, { isActive: false });

    const response = await request(getServer())
      .post(loginEndpoint)
      .send(credentials)
      .expect(401);

    expect(response.body).not.toHaveProperty('accessToken');
  });
});
