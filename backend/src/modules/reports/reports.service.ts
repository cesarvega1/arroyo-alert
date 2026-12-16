import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { EntityManager } from 'typeorm';
import { IncidentCategory } from '../incident-categories/entities/incident-category.entity.js';
import { createReportSchema } from './dto/create-report.dto.js';
import { nearbyReportsQuerySchema } from './dto/nearby-reports-query.dto.js';
import {
  listReportsSchema,
  updateReportSchema,
} from './dto/manage-report.dto.js';
import {
  toReportResponse,
  toStoredReportResponse,
} from './dto/report-response.dto.js';
import type {
  NearbyReportResponseDto,
  PaginatedReportsResponseDto,
  ReportResponseData,
  ReportResponseDto,
} from './dto/report-response.dto.js';
import { Report } from './entities/report.entity.js';
import { ReportVerificationStatus } from './enums/report-verification-status.enum.js';
import { buildNearbyReportsQuery } from './queries/nearby-reports.query.js';
import { ReportAccessPolicy } from './report-access.policy.js';
import type { ReportCaller } from './report-access.policy.js';

@Injectable()
export class ReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: ReportAccessPolicy,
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
          await this.requireActiveCategory(manager, categoryId);

          return manager.save(Report, {
            userId,
            categoryId,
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
    user: ReportCaller,
    input: unknown,
  ): Promise<NearbyReportResponseDto[]> {
    const scope = await this.access.readScope(user);

    const result = nearbyReportsQuerySchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }

    const { sql, parameters } = buildNearbyReportsQuery(
      result.data,
      scope.userId,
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

  async findAll(
    user: ReportCaller,
    input: unknown,
  ): Promise<PaginatedReportsResponseDto> {
    const scope = await this.access.readScope(user);
    const result = listReportsSchema.safeParse(input);
    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }
    const { page, limit, ...filters } = result.data;

    const [reports, total] = await this.dataSource.transaction(
      'REPEATABLE READ',
      (manager) =>
        manager.findAndCount(Report, {
          where: { ...scope, ...filters },
          order: { createdAt: 'DESC', id: 'DESC' },
          skip: (page - 1) * limit,
          take: limit,
        }),
    );
    return {
      items: reports.map(toStoredReportResponse),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(user: ReportCaller, id: string): Promise<ReportResponseDto> {
    const scope = await this.access.readScope(user);
    const report = await this.dataSource.manager.findOneBy(Report, {
      id,
      ...scope,
    });
    if (!report) {
      throw new NotFoundException('Report not found');
    }
    return toStoredReportResponse(report);
  }

  async update(
    user: ReportCaller,
    id: string,
    input: unknown,
  ): Promise<ReportResponseDto> {
    await this.access.assertCanUpdate(user);
    const result = updateReportSchema.safeParse(input);
    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }
    const { categoryId, description, latitude, longitude } = result.data;
    try {
      return await this.dataSource.transaction(
        'READ COMMITTED',
        async (manager) => {
          const report = await this.access.findEditable(
            manager,
            id,
            user.id,
            true,
          );
          if (categoryId !== undefined && categoryId !== report.categoryId) {
            await this.requireActiveCategory(manager, categoryId);
          }

          await manager.update(
            Report,
            { id, userId: user.id },
            {
              categoryId,
              description,
              location:
                longitude !== undefined && latitude !== undefined
                  ? { type: 'Point', coordinates: [longitude, latitude] }
                  : undefined,
            },
          );
          const updated = await manager.findOneByOrFail(Report, {
            id,
            userId: user.id,
          });
          return toStoredReportResponse(updated);
        },
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'Report update is currently unavailable',
        { cause: error },
      );
    }
  }

  private async requireActiveCategory(
    manager: EntityManager,
    id: string,
  ): Promise<void> {
    const category = await manager.findOne(IncidentCategory, {
      select: { id: true },
      where: { id, isActive: true },
      lock: { mode: 'pessimistic_read' },
    });
    if (!category) {
      throw new NotFoundException('Incident category is unavailable');
    }
  }
}
