import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { QueryRunner } from 'typeorm';

import {
  describe,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  it,
  expect,
} from 'vitest';

import { AppModule } from '../src/app.module.js';

import { Role } from '../src/modules/roles/entities/role.entity.js';
import { Permission } from '../src/modules/permissions/entities/permission.entity.js';
import { RolePermission } from '../src/modules/roles/entities/role-permission.entity.js';
import { User } from '../src/modules/users/entities/user.entity.js';
import { RefreshToken } from '../src/modules/auth/entities/refresh-token.entity.js';

describe('Security Database (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let queryRunner: QueryRunner;

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Tests must run in the testing environment');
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
    it('should persist refresh token family identifiers', async () => {
      const role = await createRole();
      const user = await createUser(role.id);
      const token = await createRefreshToken(user.id);

      const storedToken = await queryRunner.manager
        .getRepository(RefreshToken)
        .findOneByOrFail({ id: token.id });

      expect(storedToken.familyId).toBe(token.familyId);
      expect(storedToken.revokedAt).toBeNull();
      expect(storedToken.replacedById).toBeNull();
    });
    it('should reject duplicate refresh token hashes', async () => {
      const role = await createRole();
      const user = await createUser(role.id);
      const token = await createRefreshToken(user.id);

      const repository = queryRunner.manager.getRepository(RefreshToken);

      await expect(
        repository.insert({
          userId: user.id,
          familyId: randomUUID(),
          tokenHash: token.tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        }),
      ).rejects.toMatchObject({
        driverError: { code: '23505' },
      });
    });
    it('should reject multiple active tokens in the same family', async () => {
      const role = await createRole();
      const user = await createUser(role.id);
      const token = await createRefreshToken(user.id);

      const repository = queryRunner.manager.getRepository(RefreshToken);

      await expect(
        repository.insert({
          userId: user.id,
          familyId: token.familyId,
          tokenHash: randomUUID(),
          expiresAt: new Date(Date.now() + 60_000),
          revokedAt: null,
        }),
      ).rejects.toMatchObject({
        driverError: { code: '23505' },
      });
    });
    it('should allow a replacement after revoking the previous token', async () => {
      const role = await createRole();
      const user = await createUser(role.id);
      const token = await createRefreshToken(user.id);

      const repository = queryRunner.manager.getRepository(RefreshToken);

      await repository.update(token.id, {
        revokedAt: new Date(),
      });

      const replacement = await repository.save(
        repository.create({
          userId: user.id,
          familyId: token.familyId,
          tokenHash: randomUUID(),
          expiresAt: token.expiresAt,
          revokedAt: null,
          replacedById: null,
        }),
      );

      await repository.update(token.id, {
        replacedById: replacement.id,
      });

      const previousToken = await repository.findOneByOrFail({
        id: token.id,
      });

      expect(previousToken.revokedAt).toBeInstanceOf(Date);
      expect(previousToken.replacedById).toBe(replacement.id);
      expect(replacement.familyId).toBe(token.familyId);
      expect(replacement.revokedAt).toBeNull();
    });
  });

  beforeEach(async () => {
    queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
  });

  afterEach(async () => {
    if (queryRunner) {
      try {
        if (queryRunner.isTransactionActive) {
          await queryRunner.rollbackTransaction();
        }
      } finally {
        await queryRunner.release();
      }
    }
  });

  afterAll(async () => {
    if (app && dataSource?.isInitialized) {
      await app.close();
    }
  });

  async function createRole(): Promise<Role> {
    const repository = queryRunner.manager.getRepository(Role);

    return repository.save(
      repository.create({
        name: `TEST_${randomUUID()}`,
        description: 'Integration test role',
      }),
    );
  }

  async function createPermission(): Promise<Permission> {
    const repository = queryRunner.manager.getRepository(Permission);

    return repository.save(
      repository.create({
        name: `test.${randomUUID()}`,
        description: 'Integration test permission',
      }),
    );
  }

  async function createUser(roleId: string): Promise<User> {
    const repository = queryRunner.manager.getRepository(User);

    return repository.save(
      repository.create({
        roleId,
        fullName: 'Integration Test User',
        email: `${randomUUID()}@example.test`,
        passwordHash: 'test-only-password-hash',
      }),
    );
  }

  async function createRefreshToken(userId: string): Promise<RefreshToken> {
    const repository = queryRunner.manager.getRepository(RefreshToken);

    return repository.save(
      repository.create({
        userId,
        familyId: randomUUID(),
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        replacedById: null,
      }),
    );
  }

  it('should have the security migration registered', async () => {
    const rows: { name: string }[] = await queryRunner.query(
      'SELECT name FROM typeorm_migrations',
    );

    expect(rows).toContainEqual({
      name: 'CreateSecurityTables1795901149326',
    });
  });

  it('should generate UUID primary keys', async () => {
    const role = await createRole();

    expect(role.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('should reject duplicate role names', async () => {
    const role = await createRole();

    const repository = queryRunner.manager.getRepository(Role);

    await expect(
      repository.insert({
        name: role.name,
        description: null,
      }),
    ).rejects.toMatchObject({
      driverError: { code: '23505' },
    });
  });

  it('should reject duplicate permission names', async () => {
    const permission = await createPermission();

    const repository = queryRunner.manager.getRepository(Permission);

    await expect(
      repository.insert({
        name: permission.name,
        description: null,
      }),
    ).rejects.toMatchObject({
      driverError: { code: '23505' },
    });
  });

  it('should reject duplicate user emails', async () => {
    const role = await createRole();
    const user = await createUser(role.id);

    const repository = queryRunner.manager.getRepository(User);

    await expect(
      repository.insert({
        roleId: role.id,
        fullName: 'Duplicate User',
        email: user.email,
        passwordHash: 'test-only-hash',
      }),
    ).rejects.toMatchObject({
      driverError: { code: '23505' },
    });
  });

  it('should reject users with nonexistent roles', async () => {
    await expect(createUser(randomUUID())).rejects.toMatchObject({
      driverError: { code: '23503' },
    });
  });

  it('should reject duplicate role permission associations', async () => {
    const role = await createRole();
    const permission = await createPermission();

    const repository = queryRunner.manager.getRepository(RolePermission);

    const association = {
      roleId: role.id,
      permissionId: permission.id,
    };

    await repository.insert(association);

    await expect(repository.insert(association)).rejects.toMatchObject({
      driverError: { code: '23505' },
    });
  });

  it('should prevent deletion of roles assigned to users', async () => {
    const role = await createRole();

    await createUser(role.id);

    await expect(
      queryRunner.manager.getRepository(Role).delete(role.id),
    ).rejects.toMatchObject({
      driverError: { code: '23503' },
    });
  });

  it('should cascade role permission deletion when a role is deleted', async () => {
    const role = await createRole();
    const permission = await createPermission();

    const repository = queryRunner.manager.getRepository(RolePermission);

    await repository.insert({
      roleId: role.id,
      permissionId: permission.id,
    });

    await queryRunner.manager.getRepository(Role).delete(role.id);

    expect(
      await repository.countBy({
        roleId: role.id,
      }),
    ).toBe(0);
  });

  it('should cascade refresh token deletion when a user is deleted', async () => {
    const role = await createRole();
    const user = await createUser(role.id);

    const token = await createRefreshToken(user.id);

    await queryRunner.manager.getRepository(User).delete(user.id);

    const result = await queryRunner.manager
      .getRepository(RefreshToken)
      .findOneBy({ id: token.id });

    expect(result).toBeNull();
  });

  it('should apply default user values and timestamps', async () => {
    const role = await createRole();
    const user = await createUser(role.id);

    expect(user.isActive).toBe(true);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  it('should exclude sensitive hashes from default queries', async () => {
    const role = await createRole();
    const user = await createUser(role.id);
    const token = await createRefreshToken(user.id);

    const storedUser = await queryRunner.manager
      .getRepository(User)
      .findOneByOrFail({ id: user.id });

    const storedToken = await queryRunner.manager
      .getRepository(RefreshToken)
      .findOneByOrFail({ id: token.id });

    expect(storedUser.passwordHash).toBeUndefined();
    expect(storedToken.tokenHash).toBeUndefined();
  });
  it('should persist refresh token family identifiers', async () => {
    const role = await createRole();
    const user = await createUser(role.id);
    const token = await createRefreshToken(user.id);

    const storedToken = await queryRunner.manager
      .getRepository(RefreshToken)
      .findOneByOrFail({ id: token.id });

    expect(storedToken.familyId).toBe(token.familyId);
    expect(storedToken.revokedAt).toBeNull();
    expect(storedToken.replacedById).toBeNull();
  });

  it('should reject duplicate refresh token hashes', async () => {
    const role = await createRole();
    const user = await createUser(role.id);
    const token = await createRefreshToken(user.id);

    const repository = queryRunner.manager.getRepository(RefreshToken);

    await expect(
      repository.insert({
        userId: user.id,
        familyId: randomUUID(),
        tokenHash: token.tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).rejects.toMatchObject({
      driverError: {
        code: '23505',
        constraint: 'UQ_refresh_tokens_token_hash',
      },
    });
  });

  it('should reject multiple active tokens in the same family', async () => {
    const role = await createRole();
    const user = await createUser(role.id);
    const token = await createRefreshToken(user.id);

    const repository = queryRunner.manager.getRepository(RefreshToken);

    await expect(
      repository.insert({
        userId: user.id,
        familyId: token.familyId,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
      }),
    ).rejects.toMatchObject({
      driverError: {
        code: '23505',
        constraint: 'UQ_refresh_tokens_active_family',
      },
    });
  });

  it('should allow a replacement after revoking the previous token', async () => {
    const role = await createRole();
    const user = await createUser(role.id);
    const token = await createRefreshToken(user.id);

    const repository = queryRunner.manager.getRepository(RefreshToken);

    await repository.update(token.id, {
      revokedAt: new Date(),
    });

    const replacement = await repository.save(
      repository.create({
        userId: user.id,
        familyId: token.familyId,
        tokenHash: randomUUID(),
        expiresAt: token.expiresAt,
        revokedAt: null,
        replacedById: null,
      }),
    );

    await repository.update(token.id, {
      replacedById: replacement.id,
    });

    const previousToken = await repository.findOneByOrFail({
      id: token.id,
    });

    expect(previousToken.revokedAt).toBeInstanceOf(Date);
    expect(previousToken.replacedById).toBe(replacement.id);
    expect(replacement.familyId).toBe(token.familyId);
    expect(replacement.revokedAt).toBeNull();
    expect(replacement.expiresAt).toEqual(token.expiresAt);
  });

  it('should reject nonexistent replacement token references', async () => {
    const role = await createRole();
    const user = await createUser(role.id);
    const token = await createRefreshToken(user.id);

    const repository = queryRunner.manager.getRepository(RefreshToken);

    await expect(
      repository.update(token.id, {
        replacedById: randomUUID(),
      }),
    ).rejects.toMatchObject({
      driverError: {
        code: '23503',
        constraint: 'FK_860225ddfe4588a6d26e31b0c21',
      },
    });
  });
});
