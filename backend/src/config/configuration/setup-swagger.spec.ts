import type { INestApplication } from '@nestjs/common';

import { SwaggerModule } from '@nestjs/swagger';

import type { OpenAPIObject } from '@nestjs/swagger';

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

import { applyStrictRequestSchemas, setupSwagger } from './setup-swagger.js';

import appConfig from './app.config.js';

import { REFRESH_TOKEN_COOKIE } from '../../modules/auth/constants/auth-cookie.constant.js';

describe('Swagger Configuration', () => {
  function spyOnCreateDocument() {
    return vi.spyOn(SwaggerModule, 'createDocument');
  }

  function spyOnSetup() {
    return vi.spyOn(SwaggerModule, 'setup');
  }

  let createDocumentSpy: ReturnType<typeof spyOnCreateDocument>;
  let setupSpy: ReturnType<typeof spyOnSetup>;

  function createDocument(): OpenAPIObject {
    return {
      openapi: '3.0.0',

      info: {
        title: 'Test API',
        version: '1.0.0',
      },

      paths: {},

      components: {
        schemas: {
          RegisterRequestDoc: {
            type: 'object',
            properties: {
              email: {
                type: 'string',
              },
            },
          },

          LoginRequestDoc: {
            type: 'object',
            properties: {
              email: {
                type: 'string',
              },
            },
          },

          CreateReportRequestDoc: {
            type: 'object',
            properties: { categoryId: { type: 'string', format: 'uuid' } },
          },
          UpdateReportRequestDoc: { type: 'object' },

          UserResponseDoc: {
            type: 'object',
          },
        },
      },
    };
  }

  function createApplication(
    environment = 'development',
    apiPrefix = 'api/v1',
  ) {
    const get = vi.fn().mockReturnValue({
      environment,
      apiPrefix,
      port: 3000,
    });

    const app = {
      get,
    } as unknown as INestApplication;

    return {
      app,
      get,
    };
  }

  beforeEach(() => {
    createDocumentSpy = spyOnCreateDocument().mockReturnValue(createDocument());
    setupSpy = spyOnSetup().mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Strict request schemas', () => {
    it('should disallow additional registration properties', () => {
      const document = createDocument();

      applyStrictRequestSchemas(document);

      expect(document.components?.schemas?.RegisterRequestDoc).toMatchObject({
        additionalProperties: false,
      });
    });

    it('should disallow additional login properties', () => {
      const document = createDocument();

      applyStrictRequestSchemas(document);

      expect(document.components?.schemas?.LoginRequestDoc).toMatchObject({
        additionalProperties: false,
      });
    });

    it('should preserve existing schema properties', () => {
      const document = createDocument();

      applyStrictRequestSchemas(document);

      expect(document.components?.schemas?.RegisterRequestDoc).toMatchObject({
        type: 'object',
        properties: {
          email: {
            type: 'string',
          },
        },
      });
    });

    it('should disallow additional report creation properties', () => {
      const document = createDocument();

      applyStrictRequestSchemas(document);

      expect(
        document.components?.schemas?.CreateReportRequestDoc,
      ).toMatchObject({
        additionalProperties: false,
      });
    });

    it('should not modify unrelated response schemas', () => {
      const document = createDocument();

      applyStrictRequestSchemas(document);

      expect(document.components?.schemas?.UserResponseDoc).toEqual({
        type: 'object',
      });
    });

    it('should reject missing registration schemas', () => {
      const document = createDocument();

      delete document.components?.schemas?.RegisterRequestDoc;

      expect(() => applyStrictRequestSchemas(document)).toThrow(
        'Missing OpenAPI request schema: RegisterRequestDoc',
      );
    });

    it('should reject missing login schemas', () => {
      const document = createDocument();

      delete document.components?.schemas?.LoginRequestDoc;

      expect(() => applyStrictRequestSchemas(document)).toThrow(
        'Missing OpenAPI request schema: LoginRequestDoc',
      );
    });

    it('should reject missing document components', () => {
      const document = createDocument();

      delete document.components;

      expect(() => applyStrictRequestSchemas(document)).toThrow(
        'Missing OpenAPI request schema: RegisterRequestDoc',
      );
    });

    it('should reject reference-only request schemas', () => {
      const document = createDocument();

      document.components = {
        schemas: {
          RegisterRequestDoc: {
            $ref: '#/components/schemas/AnotherSchema',
          },
        },
      };

      expect(() => applyStrictRequestSchemas(document)).toThrow(
        'Missing OpenAPI request schema: RegisterRequestDoc',
      );
    });
  });

  describe('Environment configuration', () => {
    it('should retrieve the application configuration', () => {
      const { app, get } = createApplication();

      setupSwagger(app);

      expect(get).toHaveBeenCalledWith(appConfig.KEY);
    });

    it('should enable Swagger in development', () => {
      const { app } = createApplication('development');

      setupSwagger(app);

      expect(createDocumentSpy).toHaveBeenCalledTimes(1);

      expect(setupSpy).toHaveBeenCalledTimes(1);
    });

    it('should enable Swagger in testing', () => {
      const { app } = createApplication('test');

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledTimes(1);
    });

    it('should not generate documentation in production', () => {
      const { app } = createApplication('production');

      setupSwagger(app);

      expect(createDocumentSpy).not.toHaveBeenCalled();
    });

    it('should not expose Swagger routes in production', () => {
      const { app } = createApplication('production');

      setupSwagger(app);

      expect(setupSpy).not.toHaveBeenCalled();
    });
  });

  describe('OpenAPI metadata', () => {
    it('should configure the API title and version', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(createDocumentSpy).toHaveBeenCalledWith(
        app,
        expect.objectContaining({
          info: expect.objectContaining({
            title: 'ARROYO ALERT API',
            version: '1.0.0',
          }),
        }),
      );
    });

    it('should configure the JWT Bearer security scheme', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(createDocumentSpy).toHaveBeenCalledWith(
        app,
        expect.objectContaining({
          components: expect.objectContaining({
            securitySchemes: expect.objectContaining({
              'access-token': expect.objectContaining({
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
              }),
            }),
          }),
        }),
      );
    });

    it('should configure the refresh cookie security scheme', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(createDocumentSpy).toHaveBeenCalledWith(
        app,
        expect.objectContaining({
          components: expect.objectContaining({
            securitySchemes: expect.objectContaining({
              'refresh-cookie': expect.objectContaining({
                type: 'apiKey',
                in: 'cookie',
                name: REFRESH_TOKEN_COOKIE,
              }),
            }),
          }),
        }),
      );
    });

    it('should configure the expected API tags', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(createDocumentSpy).toHaveBeenCalledWith(
        app,
        expect.objectContaining({
          tags: expect.arrayContaining([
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
        }),
      );
    });
  });

  describe('Swagger UI configuration', () => {
    it('should configure the documentation route', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledWith(
        'api/v1/docs',
        app,
        expect.any(Object),
        expect.any(Object),
      );
    });

    it('should respect a custom API prefix', () => {
      const { app } = createApplication('development', 'api/v2');

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledWith(
        'api/v2/docs',
        app,
        expect.any(Object),
        expect.objectContaining({
          jsonDocumentUrl: 'api/v2/docs-json',
        }),
      );
    });

    it('should disable persistent authorization', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledWith(
        'api/v1/docs',
        app,
        expect.any(Object),
        expect.objectContaining({
          swaggerOptions: expect.objectContaining({
            persistAuthorization: false,
          }),
        }),
      );
    });

    it('should expose only JSON raw documentation', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledWith(
        'api/v1/docs',
        app,
        expect.any(Object),
        expect.objectContaining({
          raw: ['json'],
          jsonDocumentUrl: 'api/v1/docs-json',
        }),
      );
    });

    it('should configure the documentation site title', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledWith(
        'api/v1/docs',
        app,
        expect.any(Object),
        expect.objectContaining({
          customSiteTitle: 'ARROYO ALERT API Documentation',
        }),
      );
    });

    it('should apply strict schemas before exposing documentation', () => {
      const { app } = createApplication();

      setupSwagger(app);

      expect(setupSpy).toHaveBeenCalledWith(
        'api/v1/docs',
        app,
        expect.objectContaining({
          components: expect.objectContaining({
            schemas: expect.objectContaining({
              RegisterRequestDoc: expect.objectContaining({
                additionalProperties: false,
              }),
              LoginRequestDoc: expect.objectContaining({
                additionalProperties: false,
              }),
            }),
          }),
        }),
        expect.any(Object),
      );
    });
  });
});
