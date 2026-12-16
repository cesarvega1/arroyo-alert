import { ApiProperty } from '@nestjs/swagger';

import { ReportSeverity } from '../enums/report-severity.enum.js';
import { ReportVerificationStatus } from '../enums/report-verification-status.enum.js';
import { MAX_LATITUDE, MAX_LONGITUDE } from './create-report.dto.js';
import type { Report } from '../entities/report.entity.js';

export class ReportResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  categoryId!: string;

  @ApiProperty({ example: 'Strong water current covering the street.' })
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

  @ApiProperty({
    enum: ReportVerificationStatus,
    example: ReportVerificationStatus.PENDING,
    description: 'Review state. Newly created reports are pending review.',
  })
  verificationStatus!: ReportVerificationStatus;

  @ApiProperty({
    type: String,
    enum: [...Object.values(ReportSeverity), null],
    nullable: true,
    description:
      'Assessed severity. Null indicates that severity has yet to be assessed.',
    example: null,
  })
  severity!: ReportSeverity | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string;
}

export class NearbyReportResponseDto extends ReportResponseDto {
  @ApiProperty({
    minimum: 0,
    example: 125.2,
    description: 'Geodesic distance from the requested point in meters.',
  })
  distanceMeters!: number;
}

export class PaginatedReportsResponseDto {
  @ApiProperty({ type: [ReportResponseDto] })
  items!: ReportResponseDto[];

  @ApiProperty({ example: 1, minimum: 1 })
  page!: number;

  @ApiProperty({ example: 20, minimum: 1, maximum: 100 })
  limit!: number;

  @ApiProperty({ example: 30, minimum: 0 })
  total!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  totalPages!: number;
}

export type ReportResponseData = Omit<
  ReportResponseDto,
  'createdAt' | 'updatedAt'
> & {
  createdAt: Date;
  updatedAt: Date;
};

export function toReportResponse(
  report: Omit<ReportResponseData, 'latitude' | 'longitude'>,
  { latitude, longitude }: Pick<ReportResponseData, 'latitude' | 'longitude'>,
) {
  return {
    id: report.id,
    categoryId: report.categoryId,
    description: report.description,
    latitude,
    longitude,
    verificationStatus: report.verificationStatus,
    severity: report.severity,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
  };
}

export function toStoredReportResponse(report: Report): ReportResponseDto {
  const [longitude, latitude] = report.location.coordinates;
  return toReportResponse(report, { latitude, longitude });
}
