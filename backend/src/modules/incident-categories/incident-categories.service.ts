import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import type { IncidentCategoryResponseDto } from './dto/incident-category-response.dto.js';
import { IncidentCategory } from './entities/incident-category.entity.js';

@Injectable()
export class IncidentCategoriesService {
  constructor(
    @InjectRepository(IncidentCategory)
    private readonly categories: Repository<IncidentCategory>,
  ) {}

  async findActive(): Promise<IncidentCategoryResponseDto[]> {
    try {
      const categories = await this.categories.find({
        select: { id: true, name: true, description: true },
        where: { isActive: true },
        order: { name: 'ASC', id: 'ASC' },
      });

      return categories.map(({ id, name, description }) => ({
        id,
        name,
        description,
      }));
    } catch (error) {
      throw new InternalServerErrorException(
        'Incident categories are currently unavailable',
        { cause: error },
      );
    }
  }
}
