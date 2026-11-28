import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { DataSource } from 'typeorm';

import { describe, beforeAll, afterAll, afterEach, it, expect } from 'vitest';

import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/config/configuration/setup-app.js';

import { User } from '../src/modules/users/entities/user.entity.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';

import { PasswordService } from '../src/modules/auth/services/password.service.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Auth Registration (e2e)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let passwordService: PasswordService;
  let citizenRoleId: string;

  let safeDatabase = false;

  const endpoint = '/api/v1/auth/register';

  const testEmails = new Set<string>();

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

    passwordService = app.get(PasswordService);

    const citizenRole = await dataSource.getRepository(Role).findOneByOrFail({
      name: RoleName.CITIZEN,
    });

    citizenRoleId = citizenRole.id;
  });

  afterEach(async () => {
    if (!safeDatabase || !dataSource?.isInitialized) {
      return;
    }

    const repository = dataSource.getRepository(User);

    for (const email of testEmails) {
      await repository.delete({ email });
    }

    testEmails.clear();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  function generateEmail(): string {
    const email = `${randomUUID()}@example.test`;

    testEmails.add(email);

    return email;
  }

  function createInput(email = generateEmail()) {
    return {
      fullName: 'Integration Test Citizen',
      email,
      password: 'SecurePassword2026',
    };
  }

  it('should register a citizen and return HTTP 201', async () => {
    const input = createInput();

    const response = await request(app.getHttpServer())
      .post(endpoint)
      .send(input)
      .expect(201);

    expect(response.body).toEqual({
      id: expect.any(String),
      roleId: citizenRoleId,
      fullName: input.fullName,
      email: input.email,
      isActive: true,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
  });

  it('should persist the registered citizen in PostgreSQL', async () => {
    const input = createInput();

    await request(app.getHttpServer()).post(endpoint).send(input).expect(201);

    const user = await dataSource.getRepository(User).findOneByOrFail({
      email: input.email,
    });

    expect(user.fullName).toBe(input.fullName);
    expect(user.email).toBe(input.email);
    expect(user.isActive).toBe(true);
  });

  it('should automatically assign the CITIZEN role', async () => {
    const input = createInput();

    await request(app.getHttpServer()).post(endpoint).send(input).expect(201);

    const user = await dataSource.getRepository(User).findOneOrFail({
      where: {
        email: input.email,
      },
      relations: {
        role: true,
      },
    });

    expect(user.roleId).toBe(citizenRoleId);
    expect(user.role.name).toBe(RoleName.CITIZEN);
  });

  it('should store an Argon2id password hash', async () => {
    const input = createInput();

    await request(app.getHttpServer()).post(endpoint).send(input).expect(201);

    const user = await dataSource
      .getRepository(User)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', {
        email: input.email,
      })
      .getOneOrFail();

    expect(user.passwordHash).not.toBe(input.password);

    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);

    expect(user.passwordHash).toContain('m=19456,t=2,p=1');

    expect(
      await passwordService.verify(input.password, user.passwordHash),
    ).toBe(true);
  });

  it('should never expose sensitive authentication fields', async () => {
    const response = await request(app.getHttpServer())
      .post(endpoint)
      .send(createInput())
      .expect(201);

    expect(response.body).not.toHaveProperty('password');
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(response.body).not.toHaveProperty('refreshTokens');
    expect(response.body).not.toHaveProperty('accessToken');
    expect(response.body).not.toHaveProperty('refreshToken');
  });

  it('should normalize email addresses before registration', async () => {
    const email = generateEmail();

    const response = await request(app.getHttpServer())
      .post(endpoint)
      .send(createInput(`  ${email.toUpperCase()}  `))
      .expect(201);

    expect(response.body).toHaveProperty('email', email);

    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email });

    expect(user.email).toBe(email);
  });

  it('should trim the citizen full name', async () => {
    const input = createInput();

    const response = await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...input,
        fullName: '  Test Citizen  ',
      })
      .expect(201);

    expect(response.body).toHaveProperty('fullName', 'Test Citizen');
  });

  it('should reject duplicate email addresses with HTTP 409', async () => {
    const input = createInput();

    await request(app.getHttpServer()).post(endpoint).send(input).expect(201);

    await request(app.getHttpServer()).post(endpoint).send(input).expect(409);

    const count = await dataSource.getRepository(User).countBy({
      email: input.email,
    });

    expect(count).toBe(1);
  });

  it('should reject case-insensitive duplicate emails', async () => {
    const input = createInput();

    await request(app.getHttpServer()).post(endpoint).send(input).expect(201);

    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...input,
        email: `  ${input.email.toUpperCase()}  `,
      })
      .expect(409);
  });

  it('should reject concurrent duplicate registrations', async () => {
    const input = createInput();

    const responses = await Promise.all([
      request(app.getHttpServer()).post(endpoint).send(input),

      request(app.getHttpServer()).post(endpoint).send(input),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);

    expect(statuses).toEqual([201, 409]);

    const count = await dataSource.getRepository(User).countBy({
      email: input.email,
    });

    expect(count).toBe(1);
  });

  it('should reject invalid email addresses with HTTP 400', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...createInput(),
        email: 'invalid-email',
      })
      .expect(400);
  });

  it('should reject short passwords with HTTP 400', async () => {
    const input = createInput();

    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...input,
        password: '123456',
      })
      .expect(400);

    const user = await dataSource.getRepository(User).findOneBy({
      email: input.email,
    });

    expect(user).toBeNull();
  });

  it('should reject passwords longer than 128 characters', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...createInput(),
        password: 'A'.repeat(129),
      })
      .expect(400);
  });

  it('should reject missing required fields', async () => {
    await request(app.getHttpServer()).post(endpoint).send({}).expect(400);
  });

  it('should reject invalid full names', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...createInput(),
        fullName: 'A',
      })
      .expect(400);
  });

  it('should reject unauthorized ADMIN role assignments', async () => {
    const input = createInput();

    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...input,
        role: RoleName.ADMIN,
      })
      .expect(400);

    const user = await dataSource.getRepository(User).findOneBy({
      email: input.email,
    });

    expect(user).toBeNull();
  });

  it('should reject client-provided role IDs', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...createInput(),
        roleId: citizenRoleId,
      })
      .expect(400);
  });

  it('should reject client-provided account status fields', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...createInput(),
        isActive: true,
      })
      .expect(400);
  });

  it('should reject client-provided password hashes', async () => {
    await request(app.getHttpServer())
      .post(endpoint)
      .send({
        ...createInput(),
        passwordHash: 'client-provided-hash',
      })
      .expect(400);
  });

  it('should generate different hashes for citizens with identical passwords', async () => {
    const firstInput = createInput();
    const secondInput = createInput();

    await request(app.getHttpServer())
      .post(endpoint)
      .send(firstInput)
      .expect(201);

    await request(app.getHttpServer())
      .post(endpoint)
      .send(secondInput)
      .expect(201);

    const repository = dataSource.getRepository(User);

    const firstUser = await repository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', {
        email: firstInput.email,
      })
      .getOneOrFail();

    const secondUser = await repository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', {
        email: secondInput.email,
      })
      .getOneOrFail();

    expect(firstUser.passwordHash).not.toBe(secondUser.passwordHash);

    expect(
      await passwordService.verify(firstInput.password, firstUser.passwordHash),
    ).toBe(true);

    expect(
      await passwordService.verify(
        secondInput.password,
        secondUser.passwordHash,
      ),
    ).toBe(true);
  });
});
