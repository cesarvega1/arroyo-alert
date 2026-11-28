import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { RefreshToken } from './entities/refresh-token.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([RefreshToken])],
})
export class AuthModule {}
