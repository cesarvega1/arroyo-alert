import {
  Injectable,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';

import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface.js';
import { parseReportIdentifier } from '../dto/manage-report.dto.js';
import { ReportEvidenceService } from './report-evidence.service.js';

@Injectable()
export class EvidenceUploadGuard implements CanActivate {
  constructor(private readonly evidence: ReportEvidenceService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user)
      throw new UnauthorizedException('Authentication required');
    await this.evidence.assertUploadAllowed(
      request.user,
      parseReportIdentifier(request.params.id),
    );
    if (!request.is('multipart/form-data')) {
      throw new UnsupportedMediaTypeException(
        'Evidence upload requires multipart/form-data',
      );
    }
    return true;
  }
}
