import { ApiProperty } from '@nestjs/swagger';

import type { ReportEvidence } from '../entities/report-evidence.entity.js';
import { EVIDENCE_IMAGE_MIME } from './evidence.constants.js';

export class EvidenceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  reportId!: string;

  @ApiProperty({ enum: Object.values(EVIDENCE_IMAGE_MIME) })
  mimeType!: string;

  @ApiProperty({
    type: String,
    pattern: '^[0-9]+$',
    description: 'Processed file size in bytes as a decimal string.',
    example: '52344',
  })
  fileSize!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
}

export function toEvidenceResponse(
  evidence: ReportEvidence,
): EvidenceResponseDto {
  return {
    id: evidence.id,
    reportId: evidence.reportId,
    mimeType: evidence.mimeType,
    fileSize: evidence.fileSize,
    createdAt: evidence.createdAt.toISOString(),
  };
}
