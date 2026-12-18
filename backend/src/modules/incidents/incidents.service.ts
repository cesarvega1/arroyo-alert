import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';

import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface.js';
import { AuthorizationService } from '../auth/services/authorization.service.js';
import { IncidentCategory } from '../incident-categories/entities/incident-category.entity.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import {
  createIncidentSchema,
  incidentIdSchema,
  updateIncidentSchema,
} from './dto/incident-input.dto.js';
import {
  toIncidentResponse,
  type IncidentResponseDto,
} from './dto/incident-response.dto.js';
import { Incident } from './entities/incident.entity.js';
import { IncidentStatus } from './enums/incident-status.enum.js';

type Caller = Pick<AuthenticatedUser, 'id' | 'roleId'>;

const transitions = {
  [IncidentStatus.ACTIVE]: {
    from: IncidentStatus.OPEN,
    permission: PermissionName.INCIDENTS_UPDATE,
  },
  [IncidentStatus.RESOLVED]: {
    from: IncidentStatus.ACTIVE,
    permission: PermissionName.INCIDENTS_RESOLVE,
  },
  [IncidentStatus.CLOSED]: {
    from: IncidentStatus.RESOLVED,
    permission: PermissionName.INCIDENTS_RESOLVE,
  },
} as const;

@Injectable()
export class IncidentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly authorization: AuthorizationService,
  ) {}

  create(caller: Caller, input: unknown): Promise<IncidentResponseDto> {
    return this.write(
      caller,
      PermissionName.INCIDENTS_CREATE,
      async (manager) => {
        const result = createIncidentSchema.safeParse(input);
        if (!result.success) throw new BadRequestException(result.error.issues);
        const {
          categoryId,
          title,
          description,
          latitude,
          longitude,
          severity,
        } = result.data;
        await this.requireActiveCategory(manager, categoryId);
        const incident = await manager.save(Incident, {
          categoryId,
          title,
          description,
          severity,
          location: { type: 'Point', coordinates: [longitude, latitude] },
          status: IncidentStatus.OPEN,
          resolvedAt: null,
        });
        return toIncidentResponse(incident);
      },
    );
  }

  update(
    caller: Caller,
    id: string,
    input: unknown,
  ): Promise<IncidentResponseDto> {
    return this.write(
      caller,
      PermissionName.INCIDENTS_UPDATE,
      async (manager) => {
        const result = updateIncidentSchema.safeParse(input);
        if (!result.success) throw new BadRequestException(result.error.issues);
        const incident = await this.lockIncident(manager, id);
        if (
          incident.status !== IncidentStatus.OPEN &&
          incident.status !== IncidentStatus.ACTIVE
        ) {
          throw new ConflictException(
            'Only open or active incidents can be edited',
          );
        }
        const {
          categoryId,
          title,
          description,
          severity,
          latitude,
          longitude,
        } = result.data;
        const changesCategory =
          categoryId !== undefined && categoryId !== incident.categoryId;
        if (changesCategory || longitude !== undefined) {
          await this.checkGrouping(
            manager,
            incident.id,
            changesCategory,
            longitude,
            latitude,
          );
        }
        if (changesCategory) {
          await this.requireActiveCategory(manager, categoryId);
        }
        await manager.update(Incident, incident.id, {
          categoryId,
          title,
          description,
          severity,
          location:
            latitude !== undefined && longitude !== undefined
              ? { type: 'Point', coordinates: [longitude, latitude] }
              : undefined,
        });
        return toIncidentResponse(
          await manager.findOneByOrFail(Incident, { id: incident.id }),
        );
      },
    );
  }

  activate(caller: Caller, id: string): Promise<IncidentResponseDto> {
    return this.transition(caller, id, IncidentStatus.ACTIVE);
  }

  resolve(caller: Caller, id: string): Promise<IncidentResponseDto> {
    return this.transition(caller, id, IncidentStatus.RESOLVED);
  }

  close(caller: Caller, id: string): Promise<IncidentResponseDto> {
    return this.transition(caller, id, IncidentStatus.CLOSED);
  }

  private transition(
    caller: Caller,
    id: string,
    status: keyof typeof transitions,
  ): Promise<IncidentResponseDto> {
    const { from, permission } = transitions[status];
    return this.write(caller, permission, async (manager) => {
      const incident = await this.lockIncident(manager, id);
      if (incident.status !== from)
        throw new ConflictException('Invalid incident status transition');
      await manager.update(Incident, incident.id, {
        status,
        resolvedAt: status === IncidentStatus.RESOLVED ? new Date() : undefined,
      });
      return toIncidentResponse(
        await manager.findOneByOrFail(Incident, { id: incident.id }),
      );
    });
  }

  private async lockIncident(
    manager: EntityManager,
    id: string,
  ): Promise<Incident> {
    const result = incidentIdSchema.safeParse(id);
    if (!result.success) throw new BadRequestException('Invalid incident ID');
    const incident = await manager.findOne(Incident, {
      where: { id: result.data },
      lock: { mode: 'pessimistic_write' },
    });
    if (!incident) throw new NotFoundException('Incident not found');
    return incident;
  }

  private async checkGrouping(
    manager: EntityManager,
    id: string,
    changesCategory: boolean,
    longitude?: number,
    latitude?: number,
  ): Promise<void> {
    // Compare the stored point directly to avoid rounding through GeoJSON.
    const [result] = await manager.query<{ conflict: boolean }[]>(
      `
      SELECT EXISTS (
        SELECT 1 FROM incidents i
        WHERE i.id = $1::uuid
          AND ($2::boolean OR ST_X(i.location::geometry) <> $3::double precision
               OR ST_Y(i.location::geometry) <> $4::double precision)
          AND EXISTS (SELECT 1 FROM reports r WHERE r.incident_id = i.id)
      ) AS conflict`,
      [id, changesCategory, longitude ?? null, latitude ?? null],
    );
    if (result.conflict) {
      throw new ConflictException(
        'Cannot change category or location with assigned reports',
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
    if (!category)
      throw new NotFoundException('Incident category is unavailable');
  }

  private async write(
    caller: Caller,
    permission: PermissionName,
    operation: (manager: EntityManager) => Promise<IncidentResponseDto>,
  ): Promise<IncidentResponseDto> {
    try {
      const { permissions } = await this.authorization.getAuthorizationContext(
        caller.roleId,
      );
      if (!permissions.includes(permission))
        throw new ForbiddenException('Access denied');
      return await this.dataSource.transaction('READ COMMITTED', operation);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException(
        'Incident operation is currently unavailable',
        { cause: error },
      );
    }
  }
}
