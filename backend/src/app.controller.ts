import { Controller, Get } from '@nestjs/common';

import { ApiTags, ApiOperation, ApiOkResponse } from '@nestjs/swagger';

import { AppService } from './app.service.js';

import { Public } from './modules/auth/decorators/public.decorator.js';

import { ApplicationResponseDoc } from './common/docs/application-response.doc.js';

@ApiTags('Application')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @ApiOperation({
    summary: 'Retrieve API information',
    description: 'Returns basic information about the Arroyo Alert API.',
  })
  @ApiOkResponse({
    description: 'API information retrieved successfully.',
    type: ApplicationResponseDoc,
  })
  @Public()
  @Get()
  getHello() {
    return this.appService.getHello();
  }
}
