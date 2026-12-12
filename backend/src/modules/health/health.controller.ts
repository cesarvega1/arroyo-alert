import { Controller, Get } from '@nestjs/common';

import {
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';

import { HealthService } from './health.service.js';

import { Public } from '../auth/decorators/public.decorator.js';

import { HealthResponseDoc } from './docs/health-response.doc.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @ApiOperation({
    summary: 'Check application health',
    description:
      'Returns the application status, uptime, timestamp, and database connectivity status.',
  })
  @ApiOkResponse({
    description: 'Application and database are operational.',
    type: HealthResponseDoc,
  })
  @ApiServiceUnavailableResponse({
    description: 'Database connectivity check failed.',
    type: HealthResponseDoc,
  })
  @Public()
  @Get()
  check() {
    return this.healthService.check();
  }
}
