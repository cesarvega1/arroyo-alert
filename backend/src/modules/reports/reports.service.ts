import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface.js';
import { AuthorizationService } from '../auth/services/authorization.service.js';
import { IncidentCategory } from '../incident-categories/entities/incident-category.entity.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { createReportSchema } from './dto/create-report.dto.js';
import { nearbyReportsQuerySchema } from './dto/nearby-reports-query.dto.js';
import { toReportResponse } from './dto/report-response.dto.js';
import type {
  NearbyReportResponseDto,
  ReportResponseData,
  ReportResponseDto,
} from './dto/report-response.dto.js';
import { Report } from './entities/report.entity.js';
import { ReportVerificationStatus } from './enums/report-verification-status.enum.js';
import { buildNearbyReportsQuery } from './queries/nearby-reports.query.js';

@Injectable()
export class ReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async create(userId: string, input: unknown): Promise<ReportResponseDto> {
    const result = createReportSchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }

    const { categoryId, description, latitude, longitude } = result.data;

    try {
      const report = await this.dataSource.transaction(
        'READ COMMITTED',
        async (manager) => {
          const category = await manager.findOne(IncidentCategory, {
            select: { id: true },
            where: { id: categoryId, isActive: true },
            lock: { mode: 'pessimistic_read' },
          });

          if (!category) {
            throw new NotFoundException('Incident category is unavailable');
          }

          return manager.save(Report, {
            userId,
            categoryId: category.id,
            description,
            location: { type: 'Point', coordinates: [longitude, latitude] },
            verificationStatus: ReportVerificationStatus.PENDING,
            severity: null,
          });
        },
      );

      return toReportResponse(report, { latitude, longitude });
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }

      throw new InternalServerErrorException(
        'Report creation is currently unavailable',
        { cause: error },
      );
    }
  }

  async findNearby(
    user: Pick<AuthenticatedUser, 'id' | 'roleId'>,
    input: unknown,
  ): Promise<NearbyReportResponseDto[]> {
    const context = await this.authorizationService.getAuthorizationContext(
      user.roleId,
    );
    const canRead = context.permissions.includes(PermissionName.REPORTS_READ);
    const canReadOwn = context.permissions.includes(
      PermissionName.REPORTS_READ_OWN,
    );

    if (!canRead && !canReadOwn) {
      throw new ForbiddenException('Access denied');
    }

    const result = nearbyReportsQuerySchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }

    const canReadAcrossOwners =
      canRead && context.permissions.includes(PermissionName.REPORTS_MODERATE);
    const { sql, parameters } = buildNearbyReportsQuery(
      result.data,
      canReadAcrossOwners ? undefined : user.id,
    );

    try {
      const rows = await this.dataSource.query<
        (ReportResponseData & { distanceMeters: number })[]
      >(sql, parameters);

      return rows.map((row) => ({
        ...toReportResponse(row, row),
        distanceMeters: row.distanceMeters,
      }));
    } catch (error) {
      throw new InternalServerErrorException(
        'Nearby reports are currently unavailable',
        { cause: error },
      );
    }
  }
}
