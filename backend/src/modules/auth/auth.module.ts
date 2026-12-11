import { Module } from '@nestjs/common';

import { APP_GUARD } from '@nestjs/core';

import { ConfigModule } from '@nestjs/config';
import type { ConfigType } from '@nestjs/config';

import { TypeOrmModule } from '@nestjs/typeorm';

import { ThrottlerModule } from '@nestjs/throttler';

import { JwtModule } from '@nestjs/jwt';

import jwtConfig from '../../config/configuration/jwt.config.js';

import { RefreshToken } from './entities/refresh-token.entity.js';

import { Role } from '../roles/entities/role.entity.js';

import { UsersModule } from '../users/users.module.js';

import { AuthController } from './auth.controller.js';

import { AuthService } from './auth.service.js';

import { PasswordService } from './services/password.service.js';

import { TokenService } from './services/token.service.js';

import { RefreshTokenService } from './services/refresh-token.service.js';

import { AuthorizationService } from './services/authorization.service.js';

import { AuthenticationGuard } from './guards/authentication.guard.js';

import { RolesGuard } from './guards/roles.guard.js';

import { PermissionsGuard } from './guards/permissions.guard.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([RefreshToken, Role]),

    UsersModule,

    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 5,
      },
    ]),

    JwtModule.registerAsync({
      imports: [ConfigModule],

      inject: [jwtConfig.KEY],

      useFactory: (config: ConfigType<typeof jwtConfig>) => ({
        secret: config.accessSecret,

        signOptions: {
          algorithm: 'HS256',
          expiresIn: config.accessExpiresIn,
          issuer: config.issuer,
          audience: config.audience,
        },

        verifyOptions: {
          algorithms: ['HS256'],
          issuer: config.issuer,
          audience: config.audience,
          ignoreExpiration: false,
        },
      }),
    }),
  ],

  controllers: [AuthController],

  providers: [
    AuthService,
    PasswordService,
    TokenService,
    RefreshTokenService,
    AuthorizationService,

    {
      provide: APP_GUARD,
      useClass: AuthenticationGuard,
    },

    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },

    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
  ],

  exports: [
    AuthService,
    PasswordService,
    TokenService,
    RefreshTokenService,
    AuthorizationService,
  ],
})
export class AuthModule {}
