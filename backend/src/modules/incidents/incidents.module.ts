import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module.js';
import { Incident } from './entities/incident.entity.js';
import { IncidentsService } from './incidents.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Incident]), AuthModule],
  providers: [IncidentsService],
  exports: [IncidentsService],
})
export class IncidentsModule {}
