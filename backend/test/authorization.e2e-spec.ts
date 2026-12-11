import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import { Controller, Get } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import { DataSource } from 'typeorm';

import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import request from 'supertest';

import { AppModule } from '../src/app.module.js';

import { setupApp } from '../src/config/configuration/setup-app.js';

import { User } from '../src/modules/users/entities/user.entity.js';

import { Role } from '../src/modules/roles/entities/role.entity.js';

import { RolePermission } from '../src/modules/roles/entities/role-permission.entity.js';

import { Permission } from '../src/modules/permissions/entities/permission.entity.js';

import { RoleName } from '../src/modules/roles/enums/role-name.enum.js';

import { PermissionName } from '../src/modules/permissions/enums/permission-name.enum.js';

import { TokenService } from '../src/modules/auth/services/token.service.js';

import { AuthorizationService } from '../src/modules/auth/services/authorization.service.js';

import { Roles } from '../src/modules/auth/decorators/roles.decorator.js';

import { Permissions } from '../src/modules/auth/decorators/permissions.decorator.js';

import { Public } from '../src/modules/auth/decorators/public.decorator.js';

import { seedSecurity } from '../src/database/seeds/security.seed.js';

@Controller('testing/authorization')
class AuthorizationTestController {
  @Roles(RoleName.ADMIN)
  @Get('admin')
  admin() {
    return { access: 'granted' };
  }

  @Roles(RoleName.MODERATOR)
  @Get('moderator')
  moderator() {
    return { access: 'granted' };
  }

  @Roles(RoleName.ADMIN, RoleName.MODERATOR)
  @Get('staff')
  staff() {
    return { access: 'granted' };
  }

  @Permissions(PermissionName.REPORTS_CREATE)
  @Get('create-report')
  createReport() {
    return { access: 'granted' };
  }

  @Permissions(PermissionName.REPORTS_MODERATE, PermissionName.REPORTS_VERIFY)
  @Get('moderate-report')
  moderateReport() {
    return { access: 'granted' };
  }

  @Permissions(PermissionName.PERMISSIONS_MANAGE)
  @Get('manage-permissions')
  managePermissions() {
    return { access: 'granted' };
  }

  @Permissions(PermissionName.ALERTS_PUBLISH)
  @Get('publish-alert')
  publishAlert() {
    return { access: 'granted' };
  }

  @Roles(RoleName.ADMIN, RoleName.MODERATOR)
  @Permissions(PermissionName.REPORTS_VERIFY)
  @Get('combined')
  combined() {
    return { access: 'granted' };
  }

  @Roles(RoleName.MODERATOR)
  @Permissions(PermissionName.ALERTS_PUBLISH)
  @Get('combined-restricted')
  combinedRestricted() {
    return { access: 'granted' };
  }

  @Roles()
  @Get('empty-roles')
  emptyRoles() {
    return { access: 'granted' };
  }

  @Permissions()
  @Get('empty-permissions')
  emptyPermissions() {
    return { access: 'granted' };
  }

  @Public()
  @Roles(RoleName.ADMIN)
  @Get('public-restricted')
  publicRestricted() {
    return { access: 'granted' };
  }

  @Public()
  @Permissions(PermissionName.USERS_READ)
  @Get('public-permission')
  publicPermission() {
    return { access: 'granted' };
  }
}

describe('Roles and Permissions Authorization (e2e)', () => {
  let app: INestApplication<Server> | undefined;

  let dataSource: DataSource;

  let tokenService: TokenService;

  let authorizationService: AuthorizationService;

  let safeDatabase = false;

  const testEmails = new Set<string>();

  const baseEndpoint = '/api/v1/testing/authorization';

  const profileEndpoint = '/api/v1/auth/me';

  beforeEach(async () => {
    safeDatabase = false;

    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Unsafe testing environment');
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],

      controllers: [AuthorizationTestController],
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

    authorizationService = app.get(AuthorizationService);
  });

  afterEach(async () => {
    try {
      vi.restoreAllMocks();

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

  async function createAuthenticatedUser(roleName: RoleName) {
    const email = `${randomUUID()}@example.test`;

    testEmails.add(email);

    await request(getServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Authorization Integration User',
        email,
        password: 'SecurePassword2026',
      })
      .expect(201);

    const role = await dataSource.getRepository(Role).findOneByOrFail({
      name: roleName,
    });

    const usersRepository = dataSource.getRepository(User);

    await usersRepository.update({ email }, { roleId: role.id });

    const user = await usersRepository.findOneByOrFail({
      email,
    });

    const accessToken = await tokenService.generateAccessToken(user.id);

    return {
      user,
      role,
      accessToken,
    };
  }

  function authorizedRequest(endpoint: string, accessToken: string) {
    return request(getServer())
      .get(endpoint)
      .set('Authorization', `Bearer ${accessToken}`);
  }

  describe('Authentication requirements', () => {
    it('should reject unauthenticated role-restricted requests', async () => {
      await request(getServer()).get(`${baseEndpoint}/admin`).expect(401);
    });

    it('should reject unauthenticated permission-restricted requests', async () => {
      await request(getServer())
        .get(`${baseEndpoint}/manage-permissions`)
        .expect(401);
    });

    it('should reject invalid access tokens before authorization', async () => {
      await authorizedRequest(`${baseEndpoint}/admin`, 'invalid-token').expect(
        401,
      );
    });

    it('should preserve unrestricted public endpoints', async () => {
      await request(getServer()).get('/api/v1/health').expect(200);
    });
  });

  describe('Role-based authorization', () => {
    it.each([
      [RoleName.ADMIN, 200],
      [RoleName.MODERATOR, 403],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should evaluate administrator access for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/admin`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );

    it.each([
      [RoleName.ADMIN, 403],
      [RoleName.MODERATOR, 200],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should evaluate moderator access for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/moderator`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );

    it.each([
      [RoleName.ADMIN, 200],
      [RoleName.MODERATOR, 200],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should evaluate staff access for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/staff`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );
  });

  describe('Permission-based authorization', () => {
    it.each(Object.values(RoleName))(
      'should allow profile access for %s',
      async (roleName) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(profileEndpoint, session.accessToken).expect(
          200,
        );
      },
    );

    it.each(Object.values(RoleName))(
      'should allow report creation permission for %s',
      async (roleName) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/create-report`,
          session.accessToken,
        ).expect(200);
      },
    );

    it.each([
      [RoleName.ADMIN, 200],
      [RoleName.MODERATOR, 200],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should evaluate moderation permissions for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/moderate-report`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );

    it.each([
      [RoleName.ADMIN, 200],
      [RoleName.MODERATOR, 403],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should evaluate permission management access for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/manage-permissions`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );

    it.each([
      [RoleName.ADMIN, 200],
      [RoleName.MODERATOR, 403],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should evaluate alert publication access for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/publish-alert`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );
  });

  describe('Combined authorization', () => {
    it.each([
      [RoleName.ADMIN, 200],
      [RoleName.MODERATOR, 200],
      [RoleName.CITIZEN, 403],
    ] as const)(
      'should enforce combined requirements for %s',
      async (roleName, expectedStatus) => {
        const session = await createAuthenticatedUser(roleName);

        await authorizedRequest(
          `${baseEndpoint}/combined`,
          session.accessToken,
        ).expect(expectedStatus);
      },
    );

    it('should reject users with the required permission but without the required role', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      await authorizedRequest(
        `${baseEndpoint}/combined-restricted`,
        session.accessToken,
      ).expect(403);
    });

    it('should reject users with the required role but without the required permission', async () => {
      const session = await createAuthenticatedUser(RoleName.MODERATOR);

      await authorizedRequest(
        `${baseEndpoint}/combined-restricted`,
        session.accessToken,
      ).expect(403);
    });

    it('should retrieve authorization context only once when both guards are used', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      const authorizationSpy = vi.spyOn(
        authorizationService,
        'getAuthorizationContext',
      );

      await authorizedRequest(
        `${baseEndpoint}/combined`,
        session.accessToken,
      ).expect(200);

      expect(authorizationSpy).toHaveBeenCalledTimes(1);

      expect(authorizationSpy).toHaveBeenCalledWith(session.user.roleId);
    });
  });

  describe('Secure configuration', () => {
    it('should deny empty role requirements', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      await authorizedRequest(
        `${baseEndpoint}/empty-roles`,
        session.accessToken,
      ).expect(403);
    });

    it('should deny empty permission requirements', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      await authorizedRequest(
        `${baseEndpoint}/empty-permissions`,
        session.accessToken,
      ).expect(403);
    });

    it('should not bypass role restrictions on public routes', async () => {
      await request(getServer())
        .get(`${baseEndpoint}/public-restricted`)
        .expect(401);
    });

    it('should not bypass permission restrictions on public routes', async () => {
      await request(getServer())
        .get(`${baseEndpoint}/public-permission`)
        .expect(401);
    });

    it('should return a generic forbidden response', async () => {
      const session = await createAuthenticatedUser(RoleName.CITIZEN);

      const response = await authorizedRequest(
        `${baseEndpoint}/admin`,
        session.accessToken,
      ).expect(403);

      expect(response.body).toMatchObject({
        statusCode: 403,
        message: 'Access denied',
      });
    });
  });

  describe('Dynamic authorization', () => {
    it('should apply role upgrades without issuing a new token', async () => {
      const session = await createAuthenticatedUser(RoleName.CITIZEN);

      await authorizedRequest(
        `${baseEndpoint}/admin`,
        session.accessToken,
      ).expect(403);

      const adminRole = await dataSource.getRepository(Role).findOneByOrFail({
        name: RoleName.ADMIN,
      });

      await dataSource
        .getRepository(User)
        .update({ id: session.user.id }, { roleId: adminRole.id });

      await authorizedRequest(
        `${baseEndpoint}/admin`,
        session.accessToken,
      ).expect(200);
    });

    it('should apply role downgrades without issuing a new token', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      await authorizedRequest(
        `${baseEndpoint}/admin`,
        session.accessToken,
      ).expect(200);

      const citizenRole = await dataSource.getRepository(Role).findOneByOrFail({
        name: RoleName.CITIZEN,
      });

      await dataSource
        .getRepository(User)
        .update({ id: session.user.id }, { roleId: citizenRole.id });

      await authorizedRequest(
        `${baseEndpoint}/admin`,
        session.accessToken,
      ).expect(403);

      await authorizedRequest(
        `${baseEndpoint}/manage-permissions`,
        session.accessToken,
      ).expect(403);
    });

    it('should reject revoked permissions without issuing a new token', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      await authorizedRequest(
        `${baseEndpoint}/manage-permissions`,
        session.accessToken,
      ).expect(200);

      const queryRunner = dataSource.createQueryRunner();

      await queryRunner.connect();

      try {
        await queryRunner.startTransaction();

        const permission = await queryRunner.manager
          .getRepository(Permission)
          .findOneByOrFail({
            name: PermissionName.PERMISSIONS_MANAGE,
          });

        const result = await queryRunner.manager
          .getRepository(RolePermission)
          .delete({
            roleId: session.role.id,
            permissionId: permission.id,
          });

        expect(result.affected).toBe(1);

        const transactionalService = new AuthorizationService(
          queryRunner.manager.getRepository(Role),
        );

        const authorizationSpy = vi
          .spyOn(authorizationService, 'getAuthorizationContext')
          .mockImplementation((roleId) =>
            transactionalService.getAuthorizationContext(roleId),
          );

        try {
          await authorizedRequest(
            `${baseEndpoint}/manage-permissions`,
            session.accessToken,
          ).expect(403);
        } finally {
          authorizationSpy.mockRestore();
        }
      } finally {
        try {
          if (queryRunner.isTransactionActive) {
            await queryRunner.rollbackTransaction();
          }
        } finally {
          await queryRunner.release();
        }
      }

      await authorizedRequest(
        `${baseEndpoint}/manage-permissions`,
        session.accessToken,
      ).expect(200);
    });
  });

  // AA-020: Committed permission revocation and restoration.

  describe('Committed permission changes', () => {
    async function withRevokedPermission(
      roleId: string,
      permissionName: PermissionName,
      callback: () => Promise<void>,
    ): Promise<void> {
      if (!safeDatabase || !dataSource.isInitialized) {
        throw new Error('Unsafe testing database connection');
      }

      const permission = await dataSource
        .getRepository(Permission)
        .findOneByOrFail({
          name: permissionName,
        });

      const repository = dataSource.getRepository(RolePermission);

      const assignment = {
        roleId,
        permissionId: permission.id,
      };

      await repository.findOneByOrFail(assignment);

      try {
        const result = await repository.delete(assignment);

        expect(result.affected).toBe(1);

        await callback();
      } finally {
        await repository
          .createQueryBuilder()
          .insert()
          .into(RolePermission)
          .values(assignment)
          .orIgnore()
          .execute();
      }
    }

    it('should enforce committed permission revocation without issuing a new access token', async () => {
      const session = await createAuthenticatedUser(RoleName.ADMIN);

      const endpoint = `${baseEndpoint}/manage-permissions`;

      await authorizedRequest(endpoint, session.accessToken).expect(200);

      await withRevokedPermission(
        session.role.id,
        PermissionName.PERMISSIONS_MANAGE,
        async () => {
          await authorizedRequest(endpoint, session.accessToken).expect(403);
        },
      );

      await authorizedRequest(endpoint, session.accessToken).expect(200);
    });

    it('should apply permission revocation to every user sharing the affected role', async () => {
      const firstSession = await createAuthenticatedUser(RoleName.ADMIN);

      const secondSession = await createAuthenticatedUser(RoleName.ADMIN);

      const endpoint = `${baseEndpoint}/manage-permissions`;

      await authorizedRequest(endpoint, firstSession.accessToken).expect(200);

      await authorizedRequest(endpoint, secondSession.accessToken).expect(200);

      await withRevokedPermission(
        firstSession.role.id,
        PermissionName.PERMISSIONS_MANAGE,
        async () => {
          await authorizedRequest(endpoint, firstSession.accessToken).expect(
            403,
          );

          await authorizedRequest(endpoint, secondSession.accessToken).expect(
            403,
          );
        },
      );

      await authorizedRequest(endpoint, firstSession.accessToken).expect(200);

      await authorizedRequest(endpoint, secondSession.accessToken).expect(200);
    });

    it('should preserve permissions belonging to unrelated roles', async () => {
      const administrator = await createAuthenticatedUser(RoleName.ADMIN);

      const moderator = await createAuthenticatedUser(RoleName.MODERATOR);

      const endpoint = `${baseEndpoint}/create-report`;

      await authorizedRequest(endpoint, administrator.accessToken).expect(200);

      await authorizedRequest(endpoint, moderator.accessToken).expect(200);

      await withRevokedPermission(
        administrator.role.id,
        PermissionName.REPORTS_CREATE,
        async () => {
          await authorizedRequest(endpoint, administrator.accessToken).expect(
            403,
          );

          await authorizedRequest(endpoint, moderator.accessToken).expect(200);
        },
      );

      await authorizedRequest(endpoint, administrator.accessToken).expect(200);
    });

    it('should require every permission on a multi-permission endpoint', async () => {
      const session = await createAuthenticatedUser(RoleName.MODERATOR);

      const endpoint = `${baseEndpoint}/moderate-report`;

      await authorizedRequest(endpoint, session.accessToken).expect(200);

      await withRevokedPermission(
        session.role.id,
        PermissionName.REPORTS_VERIFY,
        async () => {
          await authorizedRequest(endpoint, session.accessToken).expect(403);
        },
      );

      await authorizedRequest(endpoint, session.accessToken).expect(200);

      await withRevokedPermission(
        session.role.id,
        PermissionName.REPORTS_MODERATE,
        async () => {
          await authorizedRequest(endpoint, session.accessToken).expect(403);
        },
      );

      await authorizedRequest(endpoint, session.accessToken).expect(200);
    });

    it('should deny combined access when the required permission is revoked', async () => {
      const session = await createAuthenticatedUser(RoleName.MODERATOR);

      await authorizedRequest(
        `${baseEndpoint}/combined`,
        session.accessToken,
      ).expect(200);

      await withRevokedPermission(
        session.role.id,
        PermissionName.REPORTS_VERIFY,
        async () => {
          await authorizedRequest(
            `${baseEndpoint}/moderator`,
            session.accessToken,
          ).expect(200);

          await authorizedRequest(
            `${baseEndpoint}/combined`,
            session.accessToken,
          ).expect(403);
        },
      );

      await authorizedRequest(
        `${baseEndpoint}/combined`,
        session.accessToken,
      ).expect(200);
    });

    it('should enforce permission revocation on the real authenticated profile endpoint', async () => {
      const session = await createAuthenticatedUser(RoleName.CITIZEN);

      await authorizedRequest(profileEndpoint, session.accessToken).expect(200);

      await withRevokedPermission(
        session.role.id,
        PermissionName.USERS_READ_OWN,
        async () => {
          await authorizedRequest(profileEndpoint, session.accessToken).expect(
            403,
          );

          await authorizedRequest(
            `${baseEndpoint}/create-report`,
            session.accessToken,
          ).expect(200);
        },
      );

      await authorizedRequest(profileEndpoint, session.accessToken).expect(200);
    });
  });
});
