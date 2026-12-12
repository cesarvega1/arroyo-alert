import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { IncidentCategory } from './entities/incident-category.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([IncidentCategory])],
  exports: [TypeOrmModule],
})
export class IncidentCategoriesModule {}
