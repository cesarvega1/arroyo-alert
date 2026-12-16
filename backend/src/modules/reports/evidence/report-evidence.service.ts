import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';

import { Report } from '../entities/report.entity.js';
import { ReportEvidence } from '../entities/report-evidence.entity.js';
import { ReportAccessPolicy } from '../report-access.policy.js';
import type { ReportCaller } from '../report-access.policy.js';
import {
  MAX_EVIDENCE_BYTES,
  MAX_EVIDENCES_PER_REPORT,
  isEvidenceMimeType,
} from './evidence.constants.js';
import { EvidenceImageService } from './evidence-image.service.js';
import type { EvidenceUpload } from './evidence-image.service.js';
import { toEvidenceResponse } from './evidence-response.dto.js';
import type { EvidenceResponseDto } from './evidence-response.dto.js';
import { EVIDENCE_STORAGE } from './evidence-storage.js';
import type { EvidenceStorage } from './evidence-storage.js';

@Injectable()
export class ReportEvidenceService {
  private readonly logger = new Logger(ReportEvidenceService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly access: ReportAccessPolicy,
    private readonly images: EvidenceImageService,
    @Inject(EVIDENCE_STORAGE) private readonly storage: EvidenceStorage,
  ) {}

  async assertUploadAllowed(
    user: ReportCaller,
    reportId: string,
  ): Promise<void> {
    await this.access.assertCanUpdate(user);
    await this.access.findEditable(this.dataSource.manager, reportId, user.id);
  }

  async upload(
    user: ReportCaller,
    reportId: string,
    file: EvidenceUpload | undefined,
    signal?: AbortSignal,
  ): Promise<EvidenceResponseDto> {
    signal?.throwIfAborted();
    const image = await this.images.process(file, signal);
    signal?.throwIfAborted();
    await this.access.assertCanUpdate(user);
    signal?.throwIfAborted();
    const storageKey = randomUUID();
    const id = randomUUID();
    try {
      await this.storage.store(storageKey, image);
    } catch (cause) {
      this.logger.error('Evidence storage write failed');
      throw new InternalServerErrorException(
        'Evidence storage is currently unavailable',
        { cause },
      );
    }

    let attemptedCommit = false;
    try {
      signal?.throwIfAborted();
      const evidence = await this.dataSource.transaction(
        'READ COMMITTED',
        async (manager) => {
          signal?.throwIfAborted();
          await this.access.findEditable(manager, reportId, user.id, true);
          signal?.throwIfAborted();
          const count = await manager.countBy(ReportEvidence, { reportId });
          if (count >= MAX_EVIDENCES_PER_REPORT) {
            throw new ConflictException(
              'The report has reached its evidence limit',
            );
          }

          signal?.throwIfAborted();
          const stored = await manager.save(ReportEvidence, {
            id,
            reportId,
            storageKey,
            mimeType: image.mimeType,
            fileSize: String(image.buffer.length),
          });
          signal?.throwIfAborted();
          attemptedCommit = true;
          return stored;
        },
      );
      return toEvidenceResponse(evidence);
    } catch (cause) {
      if (attemptedCommit) {
        // Preserve the file until the result of an interrupted commit can be confirmed.
        let committed: ReportEvidence | null;
        try {
          committed = await this.dataSource.manager.findOneBy(ReportEvidence, {
            id,
            reportId,
            storageKey,
          });
        } catch {
          this.logger.error(
            'Evidence commit outcome is unknown; reconciliation is required',
          );
          throw new InternalServerErrorException(
            'Evidence persistence is currently unavailable',
            { cause },
          );
        }
        if (committed) return toEvidenceResponse(committed);
        this.logger.error(
          'Evidence commit could not be confirmed; reconciliation is required',
        );
        throw new InternalServerErrorException(
          'Evidence persistence is currently unavailable',
          { cause },
        );
      }

      try {
        await this.storage.remove(storageKey);
      } catch {
        this.logger.error(
          'Uncommitted evidence cleanup failed; reconciliation is required',
        );
      }
      if (cause instanceof HttpException) throw cause;
      throw new InternalServerErrorException(
        'Evidence persistence is currently unavailable',
        { cause },
      );
    }
  }

  async list(
    user: ReportCaller,
    reportId: string,
  ): Promise<EvidenceResponseDto[]> {
    const scope = await this.access.readScope(user);
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      if (!(await manager.existsBy(Report, { id: reportId, ...scope }))) {
        throw new NotFoundException('Report not found');
      }
      const evidences = await manager.find(ReportEvidence, {
        select: {
          id: true,
          reportId: true,
          mimeType: true,
          fileSize: true,
          createdAt: true,
        },
        where: { reportId },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
      return evidences.map(toEvidenceResponse);
    });
  }

  async retrieve(
    user: ReportCaller,
    reportId: string,
    evidenceId: string,
  ): Promise<StreamableFile> {
    const scope = await this.access.readScope(user);
    const evidence = await this.dataSource.manager.findOneBy(ReportEvidence, {
      id: evidenceId,
      reportId,
      ...(scope.userId === undefined ? {} : { report: scope }),
    });
    if (!evidence || !isEvidenceMimeType(evidence.mimeType)) {
      throw new NotFoundException('Evidence not found');
    }

    let file: Awaited<ReturnType<EvidenceStorage['retrieve']>>;
    try {
      file = await this.storage.retrieve(evidence.storageKey);
    } catch (cause) {
      this.logger.error('Evidence storage read failed');
      throw new InternalServerErrorException(
        'Evidence storage is currently unavailable',
        { cause },
      );
    }
    if (
      !file ||
      file.size < 1 ||
      file.size > MAX_EVIDENCE_BYTES ||
      String(file.size) !== evidence.fileSize
    ) {
      file?.stream.destroy();
      this.logger.warn('Evidence file is missing or has an unexpected size');
      throw new NotFoundException('Evidence not found');
    }
    return new StreamableFile(file.stream, {
      type: evidence.mimeType,
      length: file.size,
    }).setErrorLogger(() => this.logger.error('Evidence stream failed'));
  }
}
