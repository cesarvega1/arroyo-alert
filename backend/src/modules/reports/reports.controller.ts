import { Body, Controller, Get, Header, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiExtraModels,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';

import { HttpErrorDoc } from '../../common/docs/http-error.doc.js';
import { ValidationErrorDoc } from '../../common/docs/validation-error.doc.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { CreateReportRequestDoc } from './docs/create-report-request.doc.js';
import { MAX_LATITUDE, MAX_LONGITUDE } from './dto/create-report.dto.js';
import {
  DEFAULT_NEARBY_LIMIT,
  DEFAULT_NEARBY_RADIUS_METERS,
  MAX_NEARBY_LIMIT,
  MAX_NEARBY_RADIUS_METERS,
} from './dto/nearby-reports-query.dto.js';
import {
  NearbyReportResponseDto,
  ReportResponseDto,
} from './dto/report-response.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports')
@ApiBearerAuth('access-token')
@ApiExtraModels(HttpErrorDoc, ValidationErrorDoc)
@ApiResponse({
  status: 401,
  description: 'Missing, invalid or expired access token.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 403,
  description: 'Required report permission is missing.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 500,
  description: 'Report operation is currently unavailable.',
  type: HttpErrorDoc,
})
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @ApiOperation({
    summary: 'Create a citizen report',
    description:
      'Requires reports.create and an active category. The authenticated user owns the new report, which starts PENDING with null severity.',
  })
  @ApiBody({ type: CreateReportRequestDoc, required: true })
  @ApiResponse({
    status: 201,
    description: 'Report created.',
    type: ReportResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Invalid report data, unexpected properties or malformed JSON.',
    schema: {
      oneOf: [
        { $ref: getSchemaPath(ValidationErrorDoc) },
        { $ref: getSchemaPath(HttpErrorDoc) },
      ],
    },
  })
  @ApiResponse({
    status: 404,
    description: 'The selected category is missing or inactive.',
    type: HttpErrorDoc,
  })
  @Permissions(PermissionName.REPORTS_CREATE)
  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: unknown,
  ): Promise<ReportResponseDto> {
    return this.reportsService.create(user.id, input);
  }

  @ApiOperation({
    summary: 'Find nearby reports',
    description:
      'Requires reports.read or reports.read_own. Results are limited to the caller’s reports. Callers with both reports.read and reports.moderate may see all reports in the radius. Send each documented parameter at most once, using decimal notation. Results are ordered by distance and then report ID.',
  })
  @ApiQuery({
    name: 'latitude',
    required: true,
    schema: {
      type: 'number',
      minimum: -MAX_LATITUDE,
      maximum: MAX_LATITUDE,
      example: 10.9685,
    },
  })
  @ApiQuery({
    name: 'longitude',
    required: true,
    schema: {
      type: 'number',
      minimum: -MAX_LONGITUDE,
      maximum: MAX_LONGITUDE,
      example: -74.7813,
    },
  })
  @ApiQuery({
    name: 'radiusMeters',
    required: false,
    schema: {
      type: 'number',
      minimum: 0,
      exclusiveMinimum: true,
      maximum: MAX_NEARBY_RADIUS_METERS,
      default: DEFAULT_NEARBY_RADIUS_METERS,
    },
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_NEARBY_LIMIT,
      default: DEFAULT_NEARBY_LIMIT,
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Nearby reports with distances in meters.',
    type: [NearbyReportResponseDto],
  })
  @ApiResponse({
    status: 400,
    description: 'Missing, invalid or unexpected spatial query parameters.',
    type: ValidationErrorDoc,
  })
  @Header('Cache-Control', 'no-store')
  @Get('nearby')
  findNearby(
    @CurrentUser() user: AuthenticatedUser,
    @Query() input: unknown,
  ): Promise<NearbyReportResponseDto[]> {
    return this.reportsService.findNearby(user, input);
  }
}
