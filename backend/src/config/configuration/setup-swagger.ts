import type { INestApplication } from '@nestjs/common';

import type { ConfigType } from '@nestjs/config';

import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import type { OpenAPIObject } from '@nestjs/swagger';

import appConfig from './app.config.js';

import { RegisterRequestDoc } from '../../modules/auth/docs/register-request.doc.js';

import { LoginRequestDoc } from '../../modules/auth/docs/login-request.doc.js';
import { CreateReportRequestDoc } from '../../modules/reports/docs/create-report-request.doc.js';
import { UpdateReportRequestDoc } from '../../modules/reports/docs/update-report-request.doc.js';

import { REFRESH_TOKEN_COOKIE } from '../../modules/auth/constants/auth-cookie.constant.js';

export function applyStrictRequestSchemas(document: OpenAPIObject): void {
  const strictSchemas = [
    RegisterRequestDoc.name,
    LoginRequestDoc.name,
    CreateReportRequestDoc.name,
    UpdateReportRequestDoc.name,
  ];

  for (const schemaName of strictSchemas) {
    const schema = document.components?.schemas?.[schemaName];

    if (!schema || '$ref' in schema) {
      throw new Error(`Missing OpenAPI request schema: ${schemaName}`);
    }

    schema.additionalProperties = false;
    if (schemaName === UpdateReportRequestDoc.name) {
      schema.minProperties = 1;
      schema.anyOf = [
        { required: ['latitude', 'longitude'] },
        {
          not: {
            anyOf: [{ required: ['latitude'] }, { required: ['longitude'] }],
          },
        },
      ];
    }
  }
}

export function setupSwagger(app: INestApplication): void {
  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);

  if (config.environment === 'production') {
    return;
  }

  const swaggerConfig = new DocumentBuilder()
    .setTitle('ARROYO ALERT API')
    .setDescription(
      'REST API for citizen reports, urban flood monitoring, and incident management.',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Provide a valid JWT access token.',
      },
      'access-token',
    )
    .addSecurity('refresh-cookie', {
      type: 'apiKey',
      in: 'cookie',
      name: REFRESH_TOKEN_COOKIE,
      description:
        'HttpOnly session cookie issued by the login and refresh endpoints.',
    })
    .addTag('Application', 'API information')
    .addTag('Health', 'Application health monitoring')
    .addTag('Authentication', 'Authentication and session management')
    .addTag('Incident Categories', 'Active categories for citizen reports')
    .addTag('Reports', 'Report creation and authorized nearby search')
    .addTag('Report Evidence', 'Private photographic report evidence')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);

  applyStrictRequestSchemas(document);

  SwaggerModule.setup(`${config.apiPrefix}/docs`, app, document, {
    customSiteTitle: 'ARROYO ALERT API Documentation',

    swaggerOptions: {
      persistAuthorization: false,
      displayRequestDuration: true,
      filter: true,
      docExpansion: 'none',
    },

    jsonDocumentUrl: `${config.apiPrefix}/docs-json`,

    raw: ['json'],
  });
}
