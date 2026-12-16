import { InternalServerErrorException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';

import type { IncidentCategory } from './entities/incident-category.entity.js';
import { IncidentCategoriesService } from './incident-categories.service.js';

describe('IncidentCategoriesService', () => {
  it('selects active categories in deterministic order and maps only catalog fields', async () => {
    const category = { id: 'category-id', name: 'FLOODING', description: null };
    const find = vi
      .fn()
      .mockResolvedValue([{ ...category, isActive: true, reports: [] }]);
    const service = new IncidentCategoriesService({
      find,
    } as unknown as Repository<IncidentCategory>);

    await expect(service.findActive()).resolves.toEqual([category]);
    expect(find).toHaveBeenCalledWith({
      select: { id: true, name: true, description: true },
      where: { isActive: true },
      order: { name: 'ASC', id: 'ASC' },
    });
  });

  it('returns a generic error when the category catalog is unavailable', async () => {
    const find = vi.fn().mockRejectedValue(new Error('Driver error details'));
    const service = new IncidentCategoriesService({
      find,
    } as unknown as Repository<IncidentCategory>);

    await expect(service.findActive()).rejects.toMatchObject({
      name: InternalServerErrorException.name,
      message: 'Incident categories are currently unavailable',
    });
  });
});
