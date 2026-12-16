import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { IncidentCategory } from './entities/incident-category.entity.js';
import { IncidentCategoriesController } from './incident-categories.controller.js';
import { IncidentCategoriesService } from './incident-categories.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([IncidentCategory])],
  controllers: [IncidentCategoriesController],
  providers: [IncidentCategoriesService],
  exports: [TypeOrmModule],
})
export class IncidentCategoriesModule {}
