import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

import { HealthModule } from './modules/health/health.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import refreshTokenConfig from './config/configuration/refresh-token.config.js';

import { validate } from './config/validators/env.validation.js';
import { DatabaseModule } from './database/database.module.js';

import appConfig from './config/configuration/app.config.js';
import databaseConfig from './config/configuration/database.config.js';
import jwtConfig from './config/configuration/jwt.config.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate,
      load: [appConfig, databaseConfig, jwtConfig, refreshTokenConfig],
      skipProcessEnv: true,
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
    }),

    DatabaseModule,
    HealthModule,
    RolesModule,
    PermissionsModule,
    UsersModule,
    AuthModule,
  ],

  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
