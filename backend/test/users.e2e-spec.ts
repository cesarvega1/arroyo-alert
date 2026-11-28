import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import type { INestApplication } from '@nestjs/common';

import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { describe, beforeAll, afterAll, afterEach, it, expect } from 'vitest';

import { AppModule } from '../src/app.module.js';

import { UsersService } from '../src/modules/users/users.service.js';
import { User } from '../src/modules/users/entities/user.entity.js';
import { Role } from '../src/modules/roles/entities/role.entity.js';
import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

describe('Users Service (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let usersService: UsersService;
  let roleId: string;

  const testEmails = new Set<string>();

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
      throw new Error('Unsafe database connection');
    }

    await seedSecurity(dataSource);

    usersService = app.get(UsersService);

    const role = await dataSource.getRepository(Role).findOneByOrFail({
      name: RoleName.CITIZEN,
    });

    roleId = role.id;
  });

  afterEach(async () => {
    if (!usersService) {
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
      fullName: 'Integration Test User',
      email,
      passwordHash: 'test-only-password-hash',
      roleId,
    };
  }

  it('should create and persist a user', async () => {
    const input = createInput();

    const result = await usersService.create(input);

    const storedUser = await dataSource.getRepository(User).findOneByOrFail({
      id: result.id,
    });

    expect(storedUser.email).toBe(input.email);
    expect(storedUser.roleId).toBe(roleId);
    expect(storedUser.isActive).toBe(true);
  });

  it('should normalize email before persistence', async () => {
    const email = generateEmail();

    const result = await usersService.create(
      createInput(`  ${email.toUpperCase()}  `),
    );

    expect(result.email).toBe(email);

    const storedUser = await dataSource
      .getRepository(User)
      .findOneByOrFail({ id: result.id });

    expect(storedUser.email).toBe(email);
  });

  it('should reject duplicate emails', async () => {
    const input = createInput();

    await usersService.create(input);

    await expect(usersService.create(input)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('should reject case-insensitive duplicate emails', async () => {
    const input = createInput();

    await usersService.create(input);

    await expect(
      usersService.create({
        ...input,
        email: input.email.toUpperCase(),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('should reject users with nonexistent roles', async () => {
    await expect(
      usersService.create({
        ...createInput(),
        roleId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should find a persisted user by ID', async () => {
    const user = await usersService.create(createInput());

    const result = await usersService.findById(user.id);

    expect(result.id).toBe(user.id);
    expect(result.email).toBe(user.email);
  });

  it('should find users using normalized email', async () => {
    const user = await usersService.create(createInput());

    const result = await usersService.findByEmail(
      `  ${user.email.toUpperCase()}  `,
    );

    expect(result?.id).toBe(user.id);
  });

  it('should return all users without sensitive fields', async () => {
    const user = await usersService.create(createInput());

    const result = await usersService.findAll();

    expect(result.some((item) => item.id === user.id)).toBe(true);

    for (const item of result) {
      expect(item).not.toHaveProperty('passwordHash');
      expect(item).not.toHaveProperty('refreshTokens');
    }
  });

  it('should return null for nonexistent email addresses', async () => {
    const result = await usersService.findByEmail(generateEmail());

    expect(result).toBeNull();
  });

  it('should reject nonexistent user IDs', async () => {
    await expect(usersService.findById(randomUUID())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('should persist user profile updates', async () => {
    const user = await usersService.create(createInput());

    const result = await usersService.update(user.id, {
      fullName: 'Updated Integration User',
    });

    expect(result.fullName).toBe('Updated Integration User');

    const storedUser = await usersService.findById(user.id);

    expect(storedUser.fullName).toBe('Updated Integration User');
  });

  it('should normalize updated email addresses', async () => {
    const user = await usersService.create(createInput());

    const newEmail = generateEmail();

    const result = await usersService.update(user.id, {
      email: `  ${newEmail.toUpperCase()}  `,
    });

    expect(result.email).toBe(newEmail);

    const storedUser = await usersService.findById(user.id);

    expect(storedUser.email).toBe(newEmail);
  });

  it('should reject duplicate email updates', async () => {
    const firstUser = await usersService.create(createInput());

    const secondUser = await usersService.create(createInput());

    await expect(
      usersService.update(secondUser.id, {
        email: firstUser.email,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('should prevent unauthorized role modifications', async () => {
    const user = await usersService.create(createInput());

    await expect(
      usersService.update(user.id, {
        roleId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const storedUser = await usersService.findById(user.id);

    expect(storedUser.roleId).toBe(roleId);
  });

  it('should never expose password hashes in user responses', async () => {
    const user = await usersService.create(createInput());

    const foundUser = await usersService.findById(user.id);

    const updatedUser = await usersService.update(user.id, {
      fullName: 'Secure User',
    });

    for (const response of [user, foundUser, updatedUser]) {
      expect(response).not.toHaveProperty('passwordHash');
      expect(response).not.toHaveProperty('refreshTokens');
    }
  });
});
