import type { EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';

import { IncidentCategory } from '../../modules/incident-categories/entities/incident-category.entity.js';
import { seedIncidentCategories } from './incident-categories.seed.js';

describe('seedIncidentCategories', () => {
  function fixture() {
    const builder = {
      insert: vi.fn().mockReturnThis(),
      into: vi.fn().mockReturnThis(),
      values: vi.fn().mockReturnThis(),
      orIgnore: vi.fn().mockReturnThis(),
      execute: vi.fn().mockResolvedValue(undefined),
    };
    const createQueryBuilder = vi.fn().mockReturnValue(builder);
    const transaction = vi.fn(
      async (
        run: (manager: {
          createQueryBuilder: typeof createQueryBuilder;
        }) => Promise<void>,
      ) => {
        await run({ createQueryBuilder });
      },
    );
    return {
      manager: { transaction } as unknown as EntityManager,
      transaction,
      builder,
    };
  }

  it('inserts the six named categories in one transaction and ignores existing rows', async () => {
    const { manager, transaction, builder } = fixture();
    await seedIncidentCategories(manager);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(builder.into).toHaveBeenCalledWith(IncidentCategory);
    expect(builder.values).toHaveBeenCalledWith(
      [
        'STRONG_CURRENT',
        'FLOODING',
        'WATER_ACCUMULATION',
        'VEHICLE_AFFECTED',
        'DRAINAGE_BLOCKAGE',
        'OTHER',
      ].map((name) => ({ name, description: expect.stringMatching(/\S/) })),
    );
    expect(builder.orIgnore).toHaveBeenCalledBefore(builder.execute);
    expect(builder.execute).toHaveBeenCalledTimes(1);
  });

  it('propagates insert failure so the seed runner can report failure', async () => {
    const { manager, builder } = fixture();
    const failure = new Error('insert rejected');
    builder.execute.mockRejectedValueOnce(failure);

    await expect(seedIncidentCategories(manager)).rejects.toBe(failure);
  });
});
