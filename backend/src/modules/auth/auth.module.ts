import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';

import { RefreshToken } from './entities/refresh-token.entity.js';

import { Role } from '../roles/entities/role.entity.js';
import { UsersModule } from '../users/users.module.js';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

import { PasswordService } from './services/password.service.js';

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
  ],

  controllers: [AuthController],

  providers: [AuthService, PasswordService],

  exports: [AuthService, PasswordService],
})
export class AuthModule {}
