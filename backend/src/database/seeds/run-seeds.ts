import dataSource from '../data-source.js';
import { seedSecurity } from './security.seed.js';

async function runSeeds(): Promise<void> {
  try {
    await dataSource.initialize();

    console.log('Database connection established.');
    console.log('Running security seed...');

    await seedSecurity(dataSource);

    console.log('Security seed completed successfully.');
  } catch (error) {
    console.error('Security seed failed:', error);

    process.exitCode = 1;
  } finally {
    if (dataSource.isInitialized) {
      await dataSource.destroy();

      console.log('Database connection closed.');
    }
  }
}

void runSeeds();
