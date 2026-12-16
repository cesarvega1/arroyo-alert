import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module.js';
import { ReportEvidence } from './entities/report-evidence.entity.js';
import { Report } from './entities/report.entity.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Report, ReportEvidence]), AuthModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [TypeOrmModule],
})
export class ReportsModule {}
