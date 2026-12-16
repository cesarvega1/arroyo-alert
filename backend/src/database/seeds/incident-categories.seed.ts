import type { EntityManager } from 'typeorm';

import { IncidentCategory } from '../../modules/incident-categories/entities/incident-category.entity.js';

const INITIAL_CATEGORIES = [
  {
    name: 'STRONG_CURRENT',
    description: 'Fast-moving water that may sweep away people or vehicles.',
  },
  {
    name: 'FLOODING',
    description:
      'Water overflowing into streets, buildings, or other normally dry areas.',
  },
  {
    name: 'WATER_ACCUMULATION',
    description: 'Standing water collecting on roads or in low-lying areas.',
  },
  {
    name: 'VEHICLE_AFFECTED',
    description: 'A vehicle stranded, submerged, or swept away by water.',
  },
  {
    name: 'DRAINAGE_BLOCKAGE',
    description: 'A drain or channel obstructed by debris or another blockage.',
  },
  {
    name: 'OTHER',
    description: 'A water-related hazard outside the other categories.',
  },
];

export async function seedIncidentCategories(
  manager: EntityManager,
): Promise<void> {
  await manager.transaction(async (transaction) => {
    await transaction
      .createQueryBuilder()
      .insert()
      .into(IncidentCategory)
      .values(INITIAL_CATEGORIES)
      .orIgnore()
      .execute();
  });
}
