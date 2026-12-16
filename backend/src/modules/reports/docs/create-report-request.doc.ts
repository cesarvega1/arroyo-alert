import { ApiProperty } from '@nestjs/swagger';

import {
  MAX_LATITUDE,
  MAX_LONGITUDE,
  MAX_REPORT_DESCRIPTION_LENGTH,
  MIN_REPORT_DESCRIPTION_LENGTH,
} from '../dto/create-report.dto.js';
import type { CreateReportDto } from '../dto/create-report.dto.js';

export class CreateReportRequestDoc implements CreateReportDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Identifier of an active incident category.',
  })
  categoryId!: string;

  @ApiProperty({
    minLength: MIN_REPORT_DESCRIPTION_LENGTH,
    maxLength: MAX_REPORT_DESCRIPTION_LENGTH,
    description: 'Description after trimming surrounding whitespace.',
    example: 'Strong water current covering the street.',
  })
  description!: string;

  @ApiProperty({
    minimum: -MAX_LATITUDE,
    maximum: MAX_LATITUDE,
    example: 10.9685,
  })
  latitude!: number;

  @ApiProperty({
    minimum: -MAX_LONGITUDE,
    maximum: MAX_LONGITUDE,
    example: -74.7813,
  })
  longitude!: number;
}
