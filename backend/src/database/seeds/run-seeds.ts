import dataSource from '../data-source.js';
import { seedIncidentCategories } from './incident-categories.seed.js';
import { seedSecurity } from './security.seed.js';

async function runSeeds(): Promise<void> {
  try {
    await dataSource.initialize();

    console.log('Database connection established.');
    console.log('Running security seed...');

    await seedSecurity(dataSource);

    console.log('Security seed completed successfully.');
    console.log('Running incident categories seed...');

    await seedIncidentCategories(dataSource.manager);

    console.log('Incident categories seed completed successfully.');
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'Unknown error';
    console.error(`Database seeding failed (${errorName}).`);

    process.exitCode = 1;
  } finally {
    if (dataSource.isInitialized) {
      await dataSource.destroy();

      console.log('Database connection closed.');
    }
  }
}

void runSeeds();
