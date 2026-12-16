import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiExtraModels,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';

import { HttpErrorDoc } from '../../common/docs/http-error.doc.js';
import { ValidationErrorDoc } from '../../common/docs/validation-error.doc.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-user.interface.js';
import { PermissionName } from '../permissions/enums/permission-name.enum.js';
import { CreateReportRequestDoc } from './docs/create-report-request.doc.js';
import { UpdateReportRequestDoc } from './docs/update-report-request.doc.js';
import { MAX_LATITUDE, MAX_LONGITUDE } from './dto/create-report.dto.js';
import {
  DEFAULT_REPORT_PAGE,
  DEFAULT_REPORT_PAGE_LIMIT,
  MAX_REPORT_PAGE,
  MAX_REPORT_PAGE_LIMIT,
  parseReportIdentifier,
} from './dto/manage-report.dto.js';
import {
  DEFAULT_NEARBY_LIMIT,
  DEFAULT_NEARBY_RADIUS_METERS,
  MAX_NEARBY_LIMIT,
  MAX_NEARBY_RADIUS_METERS,
} from './dto/nearby-reports-query.dto.js';
import {
  NearbyReportResponseDto,
  PaginatedReportsResponseDto,
  ReportResponseDto,
} from './dto/report-response.dto.js';
import { ReportSeverity } from './enums/report-severity.enum.js';
import { ReportVerificationStatus } from './enums/report-verification-status.enum.js';
import { ReportThrottle } from './report-throttle.decorator.js';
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
@ApiResponse({
  status: 429,
  description: 'Report request limit exceeded.',
  type: HttpErrorDoc,
})
@UseGuards(ThrottlerGuard)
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
  @ReportThrottle(30)
  @Header('Cache-Control', 'no-store')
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
  @ReportThrottle(90)
  @Get('nearby')
  findNearby(
    @CurrentUser() user: AuthenticatedUser,
    @Query() input: unknown,
  ): Promise<NearbyReportResponseDto[]> {
    return this.reportsService.findNearby(user, input);
  }

  @ApiOperation({
    summary: 'List reports in the caller’s read scope',
    description:
      'Requires reports.read or reports.read_own. Cross-owner reads require reports.read and reports.moderate. Filters are combined and pagination totals are scoped to the caller.',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_REPORT_PAGE,
      default: DEFAULT_REPORT_PAGE,
    },
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_REPORT_PAGE_LIMIT,
      default: DEFAULT_REPORT_PAGE_LIMIT,
    },
  })
  @ApiQuery({
    name: 'categoryId',
    required: false,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiQuery({
    name: 'verificationStatus',
    required: false,
    enum: ReportVerificationStatus,
  })
  @ApiQuery({ name: 'severity', required: false, enum: ReportSeverity })
  @ApiResponse({
    status: 200,
    description: 'Filtered report page.',
    type: PaginatedReportsResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid filters or pagination parameters.',
    type: ValidationErrorDoc,
  })
  @Header('Cache-Control', 'no-store')
  @ReportThrottle(60)
  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() input: unknown,
  ): Promise<PaginatedReportsResponseDto> {
    return this.reportsService.findAll(user, input);
  }

  @ApiOperation({ summary: 'Get one report in the caller’s read scope' })
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiResponse({
    status: 200,
    description: 'Report details.',
    type: ReportResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid report UUID.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 404,
    description: 'Report is unavailable in the caller’s scope.',
    type: HttpErrorDoc,
  })
  @Header('Cache-Control', 'no-store')
  @ReportThrottle(60)
  @Get(':id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ReportResponseDto> {
    return this.reportsService.findOne(user, parseReportIdentifier(id));
  }

  @ApiOperation({
    summary: 'Edit an owned pending report',
    description:
      'Requires reports.update_own and ownership. Provide at least one field and include both coordinates when changing the location.',
  })
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiBody({ type: UpdateReportRequestDoc, required: true })
  @ApiResponse({
    status: 200,
    description: 'Updated report.',
    type: ReportResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid report UUID or update body.',
    schema: {
      oneOf: [
        { $ref: getSchemaPath(ValidationErrorDoc) },
        { $ref: getSchemaPath(HttpErrorDoc) },
      ],
    },
  })
  @ApiResponse({
    status: 404,
    description: 'Report or selected incident category is unavailable.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 409,
    description: 'Only pending reports can be edited.',
    type: HttpErrorDoc,
  })
  @Header('Cache-Control', 'no-store')
  @ReportThrottle(30)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() input: unknown,
  ): Promise<ReportResponseDto> {
    return this.reportsService.update(user, parseReportIdentifier(id), input);
  }
}
