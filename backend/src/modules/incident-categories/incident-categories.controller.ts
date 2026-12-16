import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { HttpErrorDoc } from '../../common/docs/http-error.doc.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { IncidentCategoryResponseDto } from './dto/incident-category-response.dto.js';
import { IncidentCategoriesService } from './incident-categories.service.js';

@ApiTags('Incident Categories')
@ApiBearerAuth('access-token')
@Controller('incident-categories')
export class IncidentCategoriesController {
  constructor(
    private readonly incidentCategoriesService: IncidentCategoriesService,
  ) {}

  @ApiOperation({
    summary: 'List active incident categories',
    description:
      'Requires reports.create. Categories are ordered by name and then ID.',
  })
  @ApiResponse({
    status: 200,
    description: 'The active incident category catalog.',
    type: [IncidentCategoryResponseDto],
  })
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid or expired access token.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 403,
    description: 'The reports.create permission is missing.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 500,
    description: 'Incident categories are currently unavailable.',
    type: HttpErrorDoc,
  })
  @Permissions(PermissionName.REPORTS_CREATE)
  @Get()
  findActive(): Promise<IncidentCategoryResponseDto[]> {
    return this.incidentCategoriesService.findActive();
  }
}
