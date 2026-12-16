import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ReportEvidence } from './entities/report-evidence.entity.js';
import { Report } from './entities/report.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Report, ReportEvidence])],
  exports: [TypeOrmModule],
})
export class ReportsModule {}
