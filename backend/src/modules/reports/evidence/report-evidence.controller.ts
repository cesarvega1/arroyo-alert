import {
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';

import { HttpErrorDoc } from '../../../common/docs/http-error.doc.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface.js';
import { parseReportIdentifier } from '../dto/manage-report.dto.js';
import { ReportThrottle } from '../report-throttle.decorator.js';
import { EVIDENCE_IMAGE_MIME } from './evidence.constants.js';
import type { EvidenceUpload } from './evidence-image.service.js';
import { EvidenceResponseDto } from './evidence-response.dto.js';
import { EvidenceUploadGuard } from './evidence-upload.guard.js';
import { EvidenceUploadInterceptor } from './evidence-upload.interceptor.js';
import type { EvidenceUploadRequest } from './evidence-upload.interceptor.js';
import { ReportEvidenceService } from './report-evidence.service.js';

@ApiTags('Report Evidence')
@ApiBearerAuth('access-token')
@ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
@ApiResponse({
  status: 400,
  description: 'Invalid identifier or evidence request.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 401,
  description: 'Valid authentication is required.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 403,
  description: 'Required report permission is missing.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 404,
  description: 'The report or evidence is unavailable in the caller’s scope.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 429,
  description: 'Evidence request limit exceeded.',
  type: HttpErrorDoc,
})
@ApiResponse({
  status: 500,
  description: 'Evidence operation is currently unavailable.',
  type: HttpErrorDoc,
})
@UseGuards(ThrottlerGuard)
@Controller('reports/:id/evidences')
export class ReportEvidenceController {
  constructor(private readonly evidence: ReportEvidenceService) {}

  @ApiOperation({
    summary: 'Attach one image to an owned pending report',
    description:
      'Requires reports.update_own and ownership. JPEG, PNG and WebP up to 5 MiB each, with up to five images per report.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Processed evidence metadata.',
    type: EvidenceResponseDto,
  })
  @ApiResponse({
    status: 409,
    description:
      'The report is no longer pending or its evidence limit was reached.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 413,
    description: 'The request or image exceeds the size limit.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 415,
    description: 'Unsupported or mismatched image or multipart media type.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 503,
    description: 'Evidence uploads are shutting down.',
    type: HttpErrorDoc,
  })
  @Header('Cache-Control', 'private, no-store')
  @ReportThrottle(12)
  @UseGuards(EvidenceUploadGuard)
  @UseInterceptors(EvidenceUploadInterceptor)
  @Post()
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @UploadedFile() file: EvidenceUpload | undefined,
    @Req() request: EvidenceUploadRequest,
  ): Promise<EvidenceResponseDto> {
    return this.evidence.upload(
      user,
      parseReportIdentifier(id),
      file,
      request.evidenceSignal,
    );
  }

  @ApiOperation({ summary: 'List evidence metadata for a readable report' })
  @ApiResponse({
    status: 200,
    description: 'Evidence metadata in ascending creation order.',
    type: [EvidenceResponseDto],
  })
  @Header('Cache-Control', 'private, no-store')
  @ReportThrottle(60)
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<EvidenceResponseDto[]> {
    return this.evidence.list(user, parseReportIdentifier(id));
  }

  @ApiOperation({ summary: 'Stream an image belonging to a readable report' })
  @ApiParam({ name: 'evidenceId', schema: { type: 'string', format: 'uuid' } })
  @ApiResponse({
    status: 200,
    description: 'Private image stream.',
    content: Object.fromEntries(
      Object.values(EVIDENCE_IMAGE_MIME).map((mime) => [
        mime,
        { schema: { type: 'string', format: 'binary' } },
      ]),
    ),
  })
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ReportThrottle(60)
  @Get(':evidenceId')
  retrieve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
  ): Promise<StreamableFile> {
    return this.evidence.retrieve(
      user,
      parseReportIdentifier(id),
      parseReportIdentifier(evidenceId),
    );
  }
}
