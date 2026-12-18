import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { z } from 'zod';

import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface.js';
import { AuthorizationService } from '../auth/services/authorization.service.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { Report } from '../reports/entities/report.entity.js';
import { ReportVerificationStatus } from '../reports/enums/report-verification-status.enum.js';
import {
  associationSchema,
  duplicateSearchSchema,
  MAX_ASSOCIATION_METERS,
  reportIdSchema,
  searchOptionsSchema,
  type IncidentCandidate,
  type IncidentSearch,
} from './dto/incident-grouping.dto.js';
import { Incident } from './entities/incident.entity.js';
import { IncidentStatus } from './enums/incident-status.enum.js';
import { buildNearbyIncidentsQuery } from './queries/nearby-incidents.query.js';

type Caller = Pick<AuthenticatedUser, 'id' | 'roleId'>;
type GroupingReport = Pick<
  Report,
  'categoryId' | 'incidentId' | 'verificationStatus'
>;
const moderation = [
  PermissionName.REPORTS_READ,
  PermissionName.REPORTS_MODERATE,
];

function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException(result.error.issues);
  return result.data;
}

function requireEligibleReport(
  report: GroupingReport | null,
): asserts report is GroupingReport {
  if (!report) throw new NotFoundException('Report not found');
  if (report.verificationStatus !== ReportVerificationStatus.VERIFIED)
    throw new ConflictException('Only verified reports can be grouped');
}

@Injectable()
export class IncidentGroupingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authorization: AuthorizationService,
  ) {}

  suggestForReport(
    caller: Caller,
    reportId: string,
    options: unknown = {},
  ): Promise<IncidentCandidate[]> {
    return this.authorized(
      caller,
      [...moderation, PermissionName.INCIDENTS_READ],
      async () => {
        const id = validate(reportIdSchema, reportId);
        const bounds = validate(searchOptionsSchema, options);
        const [report] = await this.dataSource.query<
          (GroupingReport & { latitude: number; longitude: number })[]
        >(
          `
          SELECT category_id AS "categoryId", incident_id AS "incidentId", verification_status AS "verificationStatus",
                 ST_X(location::geometry) AS longitude, ST_Y(location::geometry) AS latitude
          FROM reports WHERE id = $1::uuid`,
          [id],
        );
        requireEligibleReport(report);
        if (report.incidentId !== null)
          throw new ConflictException('Report already assigned');
        return this.findNearby({
          ...bounds,
          categoryId: report.categoryId,
          longitude: report.longitude,
          latitude: report.latitude,
        });
      },
    );
  }

  suggestDuplicates(
    caller: Caller,
    input: unknown,
  ): Promise<IncidentCandidate[]> {
    return this.authorized(
      caller,
      [PermissionName.INCIDENTS_READ],
      (permissions) => {
        if (
          !permissions.includes(PermissionName.INCIDENTS_CREATE) &&
          !permissions.includes(PermissionName.INCIDENTS_UPDATE)
        )
          throw new ForbiddenException('Access denied');
        return this.findNearby(validate(duplicateSearchSchema, input));
      },
    );
  }

  private findNearby(search: IncidentSearch): Promise<IncidentCandidate[]> {
    const { sql, parameters } = buildNearbyIncidentsQuery(search);
    return this.dataSource.query<IncidentCandidate[]>(sql, parameters);
  }

  associate(
    caller: Caller,
    input: unknown,
  ): Promise<{ reportId: string; incidentId: string }> {
    return this.authorized(
      caller,
      [...moderation, PermissionName.INCIDENTS_UPDATE],
      () => {
        const { reportId, incidentId } = validate(associationSchema, input);
        return this.dataSource.transaction('READ COMMITTED', (manager) =>
          this.associateLocked(manager, reportId, incidentId),
        );
      },
    );
  }

  private async associateLocked(
    manager: EntityManager,
    reportId: string,
    incidentId: string,
  ) {
    // Keep this lock order consistent with incident edits and lifecycle changes.
    const incident = await manager.findOne(Incident, {
      select: { categoryId: true, status: true },
      where: { id: incidentId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    const report = await manager.findOne(Report, {
      select: {
        categoryId: true,
        incidentId: true,
        verificationStatus: true,
      },
      where: { id: reportId },
      lock: { mode: 'pessimistic_write' },
    });
    requireEligibleReport(report);
    if (
      incident.status !== IncidentStatus.OPEN &&
      incident.status !== IncidentStatus.ACTIVE
    )
      throw new ConflictException('Incident is not open or active');
    if (incident.categoryId !== report.categoryId)
      throw new ConflictException('Categories do not match');
    const [distance] = await manager.query<{ eligible: boolean }[]>(
      `
      SELECT ST_DWithin(i.location, r.location, $3::double precision) AS eligible
      FROM incidents i CROSS JOIN reports r
      WHERE i.id = $1::uuid AND r.id = $2::uuid`,
      [incidentId, reportId, MAX_ASSOCIATION_METERS],
    );
    if (!distance.eligible)
      throw new ConflictException('Report is outside the association radius');
    if (report.incidentId !== null && report.incidentId !== incidentId)
      throw new ConflictException('Report already assigned');
    if (report.incidentId === null)
      await manager.update(Report, reportId, { incidentId });
    return { reportId, incidentId };
  }

  private async authorized<T>(
    caller: Caller,
    required: PermissionName[],
    operation: (permissions: readonly PermissionName[]) => Promise<T>,
  ): Promise<T> {
    try {
      const context = await this.authorization.getAuthorizationContext(
        caller.roleId,
      );
      if (!this.authorization.hasAllPermissions(context, required))
        throw new ForbiddenException('Access denied');
      return await operation(context.permissions);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException(
        'Incident grouping is currently unavailable',
        { cause: error },
      );
    }
  }
}
