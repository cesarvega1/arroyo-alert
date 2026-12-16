import { ApiPropertyOptional } from '@nestjs/swagger';

import {
  MAX_LATITUDE,
  MAX_LONGITUDE,
  MAX_REPORT_DESCRIPTION_LENGTH,
  MIN_REPORT_DESCRIPTION_LENGTH,
} from '../dto/create-report.dto.js';
import type { UpdateReportDto } from '../dto/manage-report.dto.js';

export class UpdateReportRequestDoc implements UpdateReportDto {
  @ApiPropertyOptional({ format: 'uuid' })
  categoryId?: string;

  @ApiPropertyOptional({
    type: String,
    minLength: MIN_REPORT_DESCRIPTION_LENGTH,
    maxLength: MAX_REPORT_DESCRIPTION_LENGTH,
  })
  description?: string;

  @ApiPropertyOptional({
    type: Number,
    minimum: -MAX_LATITUDE,
    maximum: MAX_LATITUDE,
    description: 'Required when longitude is supplied.',
  })
  latitude?: number;

  @ApiPropertyOptional({
    type: Number,
    minimum: -MAX_LONGITUDE,
    maximum: MAX_LONGITUDE,
    description: 'Required when latitude is supplied.',
  })
  longitude?: number;
}
