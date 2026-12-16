import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { EnvConfig } from '../../config/schemas/env.schema.js';
import { AuthModule } from '../auth/auth.module.js';
import { ReportEvidence } from './entities/report-evidence.entity.js';
import { Report } from './entities/report.entity.js';
import { EvidenceImageService } from './evidence/evidence-image.service.js';
import { EVIDENCE_STORAGE } from './evidence/evidence-storage.js';
import { EvidenceUploadGuard } from './evidence/evidence-upload.guard.js';
import {
  EvidenceMultipartParser,
  EvidenceUploadInterceptor,
} from './evidence/evidence-upload.interceptor.js';
import { LocalEvidenceStorage } from './evidence/local-evidence.storage.js';
import { ReportEvidenceController } from './evidence/report-evidence.controller.js';
import { ReportEvidenceService } from './evidence/report-evidence.service.js';
import { ReportAccessPolicy } from './report-access.policy.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Report, ReportEvidence]), AuthModule],
  controllers: [ReportsController, ReportEvidenceController],
  providers: [
    ReportsService,
    ReportAccessPolicy,
    ReportEvidenceService,
    EvidenceImageService,
    EvidenceUploadGuard,
    EvidenceUploadInterceptor,
    EvidenceMultipartParser,
    {
      provide: EVIDENCE_STORAGE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvConfig>) =>
        new LocalEvidenceStorage({
          testing: config.get('NODE_ENV') === 'test',
          directory: config.get('REPORT_EVIDENCE_STORAGE_ROOT', {
            infer: true,
          }),
        }),
    },
  ],
  exports: [TypeOrmModule],
})
export class ReportsModule {}
