import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface.js';
import { AuthorizationService } from '../auth/services/authorization.service.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { Report } from './entities/report.entity.js';
import { ReportVerificationStatus } from './enums/report-verification-status.enum.js';

export type ReportCaller = Pick<AuthenticatedUser, 'id' | 'roleId'>;

@Injectable()
export class ReportAccessPolicy {
  constructor(private readonly authorization: AuthorizationService) {}

  async readScope(caller: ReportCaller): Promise<{ userId?: string }> {
    const { permissions } = await this.authorization.getAuthorizationContext(
      caller.roleId,
    );
    const canRead = permissions.includes(PermissionName.REPORTS_READ);
    if (!canRead && !permissions.includes(PermissionName.REPORTS_READ_OWN)) {
      throw new ForbiddenException('Access denied');
    }

    return canRead && permissions.includes(PermissionName.REPORTS_MODERATE)
      ? {}
      : { userId: caller.id };
  }

  async assertCanUpdate(caller: ReportCaller): Promise<void> {
    const { permissions } = await this.authorization.getAuthorizationContext(
      caller.roleId,
    );
    if (!permissions.includes(PermissionName.REPORTS_UPDATE_OWN)) {
      throw new ForbiddenException('Access denied');
    }
  }

  async findEditable(
    manager: EntityManager,
    id: string,
    userId: string,
    lock = false,
  ): Promise<Pick<Report, 'id' | 'categoryId' | 'verificationStatus'>> {
    const report = await manager.findOne(Report, {
      select: { id: true, categoryId: true, verificationStatus: true },
      where: { id, userId },
      lock: lock ? { mode: 'pessimistic_write' } : undefined,
    });
    if (!report) {
      throw new NotFoundException('Report not found');
    }
    if (report.verificationStatus !== ReportVerificationStatus.PENDING) {
      throw new ConflictException('Only pending reports can be edited');
    }

    return report;
  }
}
