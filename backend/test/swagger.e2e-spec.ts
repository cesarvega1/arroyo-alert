import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';

import type { ConfigType } from '@nestjs/config';

import type {
  OpenAPIObject,
  OperationObject,
  SchemaObject,
} from '@nestjs/swagger';

import { Test } from '@nestjs/testing';

import { DataSource } from 'typeorm';

import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import request from 'supertest';

import { AppModule } from '../src/app.module.js';

import appConfig from '../src/config/configuration/app.config.js';

import { setupApp } from '../src/config/configuration/setup-app.js';

import { setupSwagger } from '../src/config/configuration/setup-swagger.js';
import { getSchemaPath } from '@nestjs/swagger';

import jwtConfig from '../src/config/configuration/jwt.config.js';

import databaseConfig from '../src/config/configuration/database.config.js';

import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  REFRESH_TOKEN_COOKIE,
} from '../src/modules/auth/constants/auth-cookie.constant.js';

describe('Swagger Documentation (e2e)', () => {
  let app: INestApplication<Server>;

  let document: OpenAPIObject;

  const docsEndpoint = '/api/v1/docs';

  const jsonEndpoint = '/api/v1/docs-json';

  async function createApplication(
    environment: 'test' | 'production',
  ): Promise<INestApplication<Server>> {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Unsafe testing environment');
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const application =
      moduleFixture.createNestApplication<INestApplication<Server>>();

    try {
      const dataSource = application.get(DataSource);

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

      const config = application.get<ConfigType<typeof appConfig>>(
        appConfig.KEY,
      );

      config.environment = environment;

      setupApp(application);

      setupSwagger(application);

      await application.init();

      return application;
    } catch (error: unknown) {
      await application.close();

      throw error;
    }
  }

  function getOperation(
    path: string,
    method: 'get' | 'post' | 'patch',
  ): OperationObject {
    const operation = document.paths[path]?.[method];

    if (!operation) {
      throw new Error(`Missing OpenAPI operation: ${method} ${path}`);
    }

    return operation;
  }

  function getSchema(name: string): SchemaObject {
    const schema = document.components?.schemas?.[name];

    if (!schema || '$ref' in schema) {
      throw new Error(`Missing OpenAPI schema: ${name}`);
    }

    return schema;
  }

  beforeAll(async () => {
    app = await createApplication('test');

    const response = await request(app.getHttpServer())
      .get(jsonEndpoint)
      .expect(200);

    document = response.body as OpenAPIObject;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('Documentation availability', () => {
    it('should expose Swagger UI', async () => {
      await request(app.getHttpServer()).get(docsEndpoint).expect(200);
    });

    it('should return Swagger UI as HTML', async () => {
      await request(app.getHttpServer())
        .get(docsEndpoint)
        .expect('Content-Type', /html/)
        .expect(200);
    });

    it('should expose OpenAPI documentation as JSON', async () => {
      await request(app.getHttpServer())
        .get(jsonEndpoint)
        .expect('Content-Type', /json/)
        .expect(200);
    });

    it('should not expose YAML documentation', async () => {
      await request(app.getHttpServer()).get('/api/v1/docs-yaml').expect(404);
    });

    it('should generate a valid OpenAPI version', () => {
      expect(document.openapi).toMatch(/^3\./);
    });
  });

  describe('API metadata', () => {
    it('should document the application title', () => {
      expect(document.info.title).toBe('ARROYO ALERT API');
    });

    it('should document the API version', () => {
      expect(document.info.version).toBe('1.0.0');
    });

    it('should document application, health and authentication tags', () => {
      expect(document.tags).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'Application',
          }),
          expect.objectContaining({
            name: 'Health',
          }),
          expect.objectContaining({
            name: 'Authentication',
          }),
        ]),
      );
    });
  });

  describe('Endpoint documentation', () => {
    it.each([
      ['/api/v1', 'get'],
      ['/api/v1/health', 'get'],
      ['/api/v1/auth/register', 'post'],
      ['/api/v1/auth/login', 'post'],
      ['/api/v1/auth/refresh', 'post'],
      ['/api/v1/auth/logout', 'post'],
      ['/api/v1/auth/me', 'get'],
    ] as const)('should document %s using %s', (path, method) => {
      const operation = getOperation(path, method);

      expect(operation.summary).toBeTruthy();

      expect(operation.responses).toBeDefined();
    });

    it('should not expose test-only authorization endpoints', () => {
      const paths = Object.keys(document.paths);

      expect(
        paths.some((path) => path.includes('/testing/authorization')),
      ).toBe(false);
    });

    it('documents exactly the 16 functional operations with the expected access scheme', () => {
      const token = [{ 'access-token': [] }];
      const cookie = [{ 'refresh-cookie': [] }];
      const expected = [
        ['/api/v1', 'get', []],
        ['/api/v1/health', 'get', []],
        ['/api/v1/auth/register', 'post', []],
        ['/api/v1/auth/login', 'post', []],
        ['/api/v1/auth/refresh', 'post', cookie],
        ['/api/v1/auth/logout', 'post', []],
        ['/api/v1/auth/me', 'get', token],
        ['/api/v1/incident-categories', 'get', token],
        ['/api/v1/reports', 'get', token],
        ['/api/v1/reports', 'post', token],
        ['/api/v1/reports/nearby', 'get', token],
        ['/api/v1/reports/{id}', 'get', token],
        ['/api/v1/reports/{id}', 'patch', token],
        ['/api/v1/reports/{id}/evidences', 'get', token],
        ['/api/v1/reports/{id}/evidences', 'post', token],
        ['/api/v1/reports/{id}/evidences/{evidenceId}', 'get', token],
      ] as const;
      const methods = [
        'get',
        'put',
        'post',
        'delete',
        'options',
        'head',
        'patch',
        'trace',
      ] as const;
      const actual = Object.entries(document.paths).flatMap(
        ([path, operations]) =>
          methods
            .filter((method) => operations?.[method])
            .map((method) => `${method} ${path}`),
      );

      expect(actual.sort()).toEqual(
        expected.map(([path, method]) => `${method} ${path}`).sort(),
      );
      for (const [path, method, security] of expected) {
        const operation = getOperation(path, method);
        expect(operation.summary).toBeTruthy();
        expect(operation.security ?? []).toEqual(security);
        expect(
          Object.keys(operation.responses).some((status) =>
            /^2\d{2}$/.test(status),
          ),
        ).toBe(true);
      }
    });
  });

  describe('Security schemes', () => {
    it('should document JWT Bearer authentication', () => {
      expect(
        document.components?.securitySchemes?.['access-token'],
      ).toMatchObject({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      });
    });

    it('should document refresh token cookie authentication', () => {
      expect(
        document.components?.securitySchemes?.['refresh-cookie'],
      ).toMatchObject({
        type: 'apiKey',
        in: 'cookie',
        name: REFRESH_TOKEN_COOKIE,
      });
    });

    it('should require Bearer authentication for the user profile', () => {
      const operation = getOperation('/api/v1/auth/me', 'get');

      expect(operation.security).toContainEqual({
        'access-token': [],
      });
    });

    it('should require cookie authentication for refresh', () => {
      const operation = getOperation('/api/v1/auth/refresh', 'post');

      expect(operation.security).toContainEqual({
        'refresh-cookie': [],
      });
    });

    it.each([
      '/api/v1/auth/register',
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
    ])('should not require Bearer authentication for %s', (path) => {
      const operation = getOperation(path, 'post');

      expect(operation.security ?? []).not.toContainEqual({
        'access-token': [],
      });
    });

    it.each([
      '/api/v1/auth/login',
      '/api/v1/auth/refresh',
      '/api/v1/auth/logout',
    ])('should document the required CSRF header for %s', (path) => {
      const operation = getOperation(path, 'post');

      expect(operation.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: CSRF_HEADER,
            in: 'header',
            required: true,
            schema: expect.objectContaining({
              type: 'string',
              enum: [CSRF_HEADER_VALUE],
            }),
          }),
        ]),
      );
    });

    it('should preserve actual authentication enforcement', async () => {
      await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    });
  });

  describe('Request schemas', () => {
    it('should document all required registration fields', () => {
      const schema = getSchema('RegisterRequestDoc');

      expect(schema.required).toEqual(
        expect.arrayContaining(['fullName', 'email', 'password']),
      );

      expect(schema.required).toHaveLength(3);
    });

    it('should document registration name restrictions', () => {
      const schema = getSchema('RegisterRequestDoc');

      expect(schema.properties?.fullName).toMatchObject({
        type: 'string',
        minLength: 2,
        maxLength: 150,
      });
    });

    it('should document registration password restrictions', () => {
      const schema = getSchema('RegisterRequestDoc');

      expect(schema.properties?.password).toMatchObject({
        minLength: 15,
        maxLength: 128,
        format: 'password',
        writeOnly: true,
      });
    });

    it('should document registration email restrictions', () => {
      const schema = getSchema('RegisterRequestDoc');

      expect(schema.properties?.email).toMatchObject({
        format: 'email',
        maxLength: 254,
      });
    });

    it('should document required login fields', () => {
      const schema = getSchema('LoginRequestDoc');

      expect(schema.required).toEqual(
        expect.arrayContaining(['email', 'password']),
      );

      expect(schema.required).toHaveLength(2);
    });

    it('should document login password restrictions', () => {
      const schema = getSchema('LoginRequestDoc');

      expect(schema.properties?.password).toMatchObject({
        minLength: 1,
        maxLength: 128,
        writeOnly: true,
      });
    });

    it.each(['RegisterRequestDoc', 'LoginRequestDoc'])(
      'should reject additional properties in %s',
      (schemaName) => {
        const schema = getSchema(schemaName);

        expect(schema.additionalProperties).toBe(false);
      },
    );
  });

  describe('Response schemas', () => {
    it('should document the public user response', () => {
      const schema = getSchema('UserResponseDoc');

      expect(Object.keys(schema.properties ?? {}).sort()).toEqual(
        [
          'id',
          'roleId',
          'fullName',
          'email',
          'isActive',
          'createdAt',
          'updatedAt',
        ].sort(),
      );
    });

    it('should document the login response', () => {
      const schema = getSchema('LoginResponseDoc');

      expect(Object.keys(schema.properties ?? {}).sort()).toEqual(
        ['accessToken', 'tokenType', 'expiresIn', 'user'].sort(),
      );
    });

    it('should document the authenticated user identity', () => {
      const schema = getSchema('AuthenticatedUserDoc');

      expect(Object.keys(schema.properties ?? {}).sort()).toEqual(
        ['id', 'roleId', 'fullName', 'email', 'isActive'].sort(),
      );
    });

    it('should document HTTP error responses', () => {
      const schema = getSchema('HttpErrorDoc');

      expect(schema.properties).toHaveProperty('statusCode');

      expect(schema.properties).toHaveProperty('message');
    });

    it('should document validation error responses', () => {
      const schema = getSchema('ValidationErrorDoc');

      expect(schema.properties?.message).toMatchObject({
        type: 'array',
      });
    });

    it('should document application information', () => {
      const schema = getSchema('ApplicationResponseDoc');

      expect(schema.properties).toHaveProperty('version');

      expect(schema.properties).toHaveProperty('status');
    });

    it('should document database health information', () => {
      const schema = getSchema('HealthResponseDoc');

      expect(schema.properties).toHaveProperty('database');

      expect(schema.properties).toHaveProperty('uptime');
    });
  });

  describe('HTTP response documentation', () => {
    it.each([
      ['/api/v1/auth/register', 'post', ['201', '400', '409', '500']],
      ['/api/v1/auth/login', 'post', ['200', '400', '401', '403', '429']],
      ['/api/v1/auth/refresh', 'post', ['200', '401', '403', '429']],
      ['/api/v1/auth/logout', 'post', ['204', '403', '429']],
      ['/api/v1/auth/me', 'get', ['200', '401', '403']],
      ['/api/v1/health', 'get', ['200', '503']],
    ] as const)(
      'should document HTTP response codes for %s',
      (path, method, statuses) => {
        const operation = getOperation(path, method);

        for (const status of statuses) {
          expect(operation.responses[status]).toBeDefined();
        }
      },
    );

    it('should document session cookie creation', () => {
      const operation = getOperation('/api/v1/auth/login', 'post');

      expect(operation.responses['200']).toMatchObject({
        headers: {
          'Set-Cookie': expect.any(Object),
          'Cache-Control': expect.any(Object),
        },
      });
    });

    it('should document session cookie rotation', () => {
      const operation = getOperation('/api/v1/auth/refresh', 'post');

      expect(operation.responses['200']).toMatchObject({
        headers: {
          'Set-Cookie': expect.any(Object),
        },
      });
    });

    it('should document cookie clearing on logout', () => {
      const operation = getOperation('/api/v1/auth/logout', 'post');

      expect(operation.responses['204']).toMatchObject({
        headers: {
          'Set-Cookie': expect.any(Object),
        },
      });
    });

    it('should not document a response body for logout', () => {
      const operation = getOperation('/api/v1/auth/logout', 'post');

      expect(operation.responses['204']).not.toHaveProperty('content');
    });
  });

  describe('Sensitive information protection', () => {
    it('should not expose password hashes', () => {
      const serialized = JSON.stringify(document);

      expect(serialized).not.toContain('passwordHash');

      expect(serialized).not.toContain('password_hash');
    });

    it('should not expose refresh token hashes', () => {
      const serialized = JSON.stringify(document);

      expect(serialized).not.toContain('tokenHash');

      expect(serialized).not.toContain('token_hash');
    });

    it('should not expose JWT signing secrets', () => {
      const serialized = JSON.stringify(document);

      const configuration = app.get<ConfigType<typeof jwtConfig>>(
        jwtConfig.KEY,
      );

      const secret = configuration.accessSecret;

      expect(typeof secret).toBe('string');

      expect(secret.length).toBeGreaterThan(0);

      expect(serialized.includes('JWT_ACCESS_SECRET')).toBe(false);

      expect(serialized.includes(secret)).toBe(false);
    });

    it('should not expose database configuration secrets', () => {
      const serialized = JSON.stringify(document);

      const configuration = app.get<ConfigType<typeof databaseConfig>>(
        databaseConfig.KEY,
      );

      const password = configuration.password;

      expect(typeof password).toBe('string');

      expect(password.length).toBeGreaterThan(0);

      expect(serialized.includes('DB_PASSWORD')).toBe(false);

      expect(serialized.includes(password)).toBe(false);
    });

    it('should not expose refresh tokens in JSON response schemas', () => {
      const schema = getSchema('LoginResponseDoc');

      expect(schema.properties).not.toHaveProperty('refreshToken');
    });
  });

  describe('OpenAPI error contract security', () => {
    it.each(['/api/v1/auth/register', '/api/v1/auth/login'])(
      'should document both bad request response formats for %s',
      (path) => {
        const operation = getOperation(path, 'post');

        expect(operation.responses['400']).toMatchObject({
          content: {
            'application/json': {
              schema: {
                oneOf: expect.arrayContaining([
                  {
                    $ref: getSchemaPath('ValidationErrorDoc'),
                  },
                  {
                    $ref: getSchemaPath('HttpErrorDoc'),
                  },
                ]),
              },
            },
          },
        });
      },
    );

    it('should document the registration conflict response schema', () => {
      const operation = getOperation('/api/v1/auth/register', 'post');

      expect(operation.responses['409']).toMatchObject({
        content: {
          'application/json': {
            schema: {
              $ref: getSchemaPath('HttpErrorDoc'),
            },
          },
        },
      });
    });

    it('should document validation errors as structured arrays', () => {
      const schema = getSchema('ValidationErrorDoc');

      expect(schema.properties?.message).toMatchObject({
        type: 'array',
        items: {
          $ref: getSchemaPath('ValidationIssueDoc'),
        },
      });
    });

    it('should document conventional HTTP errors as strings', () => {
      const schema = getSchema('HttpErrorDoc');

      expect(schema.properties?.message).toMatchObject({
        type: 'string',
      });
    });

    it('should not include password properties in user response schemas', () => {
      const schemas = ['UserResponseDoc', 'AuthenticatedUserDoc'];

      for (const schemaName of schemas) {
        const schema = getSchema(schemaName);

        expect(schema.properties).not.toHaveProperty('password');

        expect(schema.properties).not.toHaveProperty('passwordHash');

        expect(schema.properties).not.toHaveProperty('refreshTokens');
      }
    });

    it('should mark registration and login passwords as write-only', () => {
      const schemas = ['RegisterRequestDoc', 'LoginRequestDoc'];

      for (const schemaName of schemas) {
        const schema = getSchema(schemaName);

        expect(schema.properties?.password).toMatchObject({
          writeOnly: true,
          format: 'password',
        });
      }
    });

    it('should not expose internal session tracking properties', () => {
      const schemas = [
        'LoginResponseDoc',
        'UserResponseDoc',
        'AuthenticatedUserDoc',
      ];

      const sensitiveProperties = [
        'refreshToken',
        'tokenHash',
        'familyId',
        'replacedById',
        'revokedAt',
      ];

      for (const schemaName of schemas) {
        const schema = getSchema(schemaName);

        for (const property of sensitiveProperties) {
          expect(schema.properties).not.toHaveProperty(property);
        }
      }
    });

    it('should not expose actual signing secrets in OpenAPI examples', () => {
      const configuration = app.get<ConfigType<typeof jwtConfig>>(
        jwtConfig.KEY,
      );

      const schema = getSchema('LoginResponseDoc');

      expect(schema.properties?.accessToken).toMatchObject({
        example: '<access-token>',
      });

      expect(JSON.stringify(schema).includes(configuration.accessSecret)).toBe(
        false,
      );
    });

    it('should not expose internal configuration schemas', () => {
      const schemas = Object.keys(document.components?.schemas ?? {});

      expect(schemas).not.toContain('RefreshToken');

      expect(schemas).not.toContain('User');

      expect(schemas).not.toContain('JwtConfig');

      expect(schemas).not.toContain('DatabaseConfig');
    });
  });

  describe('Report and category contracts', () => {
    it('documents protected catalog, creation and nearby endpoints with HTTP errors', () => {
      const catalog = getOperation('/api/v1/incident-categories', 'get');
      const creation = getOperation('/api/v1/reports', 'post');
      const nearby = getOperation('/api/v1/reports/nearby', 'get');

      for (const operation of [catalog, creation, nearby]) {
        expect(operation.security).toContainEqual({ 'access-token': [] });
        expect(operation.responses).toHaveProperty('401');
        expect(operation.responses).toHaveProperty('403');
        expect(operation.responses).toHaveProperty('500');
      }
      expect(catalog.responses).toHaveProperty('200');
      expect(creation.responses).toHaveProperty('201');
      expect(creation.responses).toHaveProperty('400');
      expect(creation.responses).toHaveProperty('404');
      expect(nearby.responses).toHaveProperty('200');
      expect(nearby.responses).toHaveProperty('400');
    });

    it('documents strict report body bounds, nearby query limits and safe response fields', () => {
      expect(getSchema('CreateReportRequestDoc')).toMatchObject({
        additionalProperties: false,
        required: ['categoryId', 'description', 'latitude', 'longitude'],
        properties: {
          categoryId: { format: 'uuid' },
          description: { minLength: 10, maxLength: 1000 },
          latitude: { type: 'number', minimum: -90, maximum: 90 },
          longitude: { type: 'number', minimum: -180, maximum: 180 },
        },
      });
      const nearby = getOperation('/api/v1/reports/nearby', 'get');
      expect(nearby.parameters).toHaveLength(4);
      const parameters = Object.fromEntries(
        (nearby.parameters ?? []).flatMap((parameter) =>
          'name' in parameter ? [[parameter.name, parameter]] : [],
        ),
      );
      expect(parameters).toMatchObject({
        latitude: {
          in: 'query',
          required: true,
          schema: { minimum: -90, maximum: 90 },
        },
        longitude: {
          in: 'query',
          required: true,
          schema: { minimum: -180, maximum: 180 },
        },
        radiusMeters: {
          in: 'query',
          required: false,
          schema: {
            minimum: 0,
            exclusiveMinimum: true,
            maximum: 10000,
            default: 1000,
          },
        },
        limit: {
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        },
      });
      const report = getSchema('ReportResponseDto');
      expect(Object.keys(report.properties ?? {}).sort()).toEqual([
        'categoryId',
        'createdAt',
        'description',
        'id',
        'latitude',
        'longitude',
        'severity',
        'updatedAt',
        'verificationStatus',
      ]);
      expect(report.properties?.severity).toMatchObject({
        nullable: true,
        enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', null],
      });
      expect(report.properties?.verificationStatus).toMatchObject({
        enum: ['PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED'],
      });
      expect(
        getSchema('NearbyReportResponseDto').properties?.distanceMeters,
      ).toMatchObject({ type: 'number', minimum: 0 });
      expect(
        Object.keys(
          getSchema('IncidentCategoryResponseDto').properties ?? {},
        ).sort(),
      ).toEqual(['description', 'id', 'name']);
    });
  });

  describe('Report management and evidence contracts', () => {
    it('documents bounded report pagination and strict updates', () => {
      const list = getOperation('/api/v1/reports', 'get');
      const detail = getOperation('/api/v1/reports/{id}', 'get');
      const update = getOperation('/api/v1/reports/{id}', 'patch');

      for (const operation of [list, detail, update]) {
        expect(operation.security).toContainEqual({ 'access-token': [] });
        expect(operation.responses).toHaveProperty('429');
      }
      expect(list.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'page',
            schema: expect.objectContaining({
              minimum: 1,
              maximum: 100,
              default: 1,
            }),
          }),
          expect.objectContaining({
            name: 'limit',
            schema: expect.objectContaining({
              type: 'integer',
              minimum: 1,
              maximum: 100,
              default: 20,
            }),
          }),
        ]),
      );
      expect(getSchema('PaginatedReportsResponseDto').required).toEqual([
        'items',
        'page',
        'limit',
        'total',
        'totalPages',
      ]);
      expect(detail.responses).toHaveProperty('404');
      expect(update.responses).toHaveProperty('409');
      const body = getSchema('UpdateReportRequestDoc');
      expect(body).toMatchObject({
        additionalProperties: false,
        minProperties: 1,
      });
      expect(body.anyOf).toHaveLength(2);
      expect(Object.keys(body.properties ?? {}).sort()).toEqual([
        'categoryId',
        'description',
        'latitude',
        'longitude',
      ]);
    });

    it('documents single-file multipart input and private binary retrieval', () => {
      const list = getOperation('/api/v1/reports/{id}/evidences', 'get');
      const upload = getOperation('/api/v1/reports/{id}/evidences', 'post');
      const image = getOperation(
        '/api/v1/reports/{id}/evidences/{evidenceId}',
        'get',
      );

      for (const operation of [list, upload, image]) {
        expect(operation.security).toContainEqual({ 'access-token': [] });
        expect(operation.responses).toHaveProperty('404');
        expect(operation.responses).toHaveProperty('429');
      }
      expect(upload.requestBody).toMatchObject({
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              additionalProperties: false,
              required: ['file'],
              properties: { file: { type: 'string', format: 'binary' } },
            },
          },
        },
      });
      for (const status of ['409', '413', '415'])
        expect(upload.responses).toHaveProperty(status);
      expect(image.responses['200']).toMatchObject({
        content: {
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
          'image/png': { schema: { type: 'string', format: 'binary' } },
          'image/webp': { schema: { type: 'string', format: 'binary' } },
        },
      });
      expect(
        Object.keys(getSchema('EvidenceResponseDto').properties ?? {}).sort(),
      ).toEqual(['createdAt', 'fileSize', 'id', 'mimeType', 'reportId']);
    });
  });

  describe('Production documentation security', () => {
    let productionApp: INestApplication<Server>;

    beforeAll(async () => {
      productionApp = await createApplication('production');
    });

    afterAll(async () => {
      if (productionApp) {
        await productionApp.close();
      }
    });

    it.each([
      '/api/v1/docs',
      '/api/v1/docs-json',
      '/api/v1/docs-yaml',
      '/api/v1/docs/swagger-ui-init.js',
    ])('should not expose %s in production mode', async (path) => {
      await request(productionApp.getHttpServer()).get(path).expect(404);
    });

    it('should preserve public API access in production mode', async () => {
      await request(productionApp.getHttpServer()).get('/api/v1').expect(200);
    });

    it('should preserve authentication requirements in production mode', async () => {
      await request(productionApp.getHttpServer())
        .get('/api/v1/auth/me')
        .expect(401);
    });
  });
});
