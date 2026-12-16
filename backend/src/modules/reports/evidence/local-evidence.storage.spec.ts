import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { EvidenceImage } from './evidence-image.service.js';
import { LocalEvidenceStorage } from './local-evidence.storage.js';

const fixture: EvidenceImage = {
  buffer: Buffer.from('test file data'),
  mimeType: 'image/png',
};

describe('LocalEvidenceStorage', () => {
  let directory: string;
  let storage: LocalEvidenceStorage;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'arroyo-storage-unit-'));
    storage = new LocalEvidenceStorage({
      testing: false,
      directory: join(directory, 'evidence'),
    });
  });

  afterEach(async () => {
    await storage.onModuleDestroy();
    await rm(directory, { recursive: true, force: true });
  });

  it('stores exclusively, retrieves the same bytes and removes a file idempotently', async () => {
    const key = randomUUID();
    await storage.store(key, fixture);
    await expect(
      storage.store(key, { ...fixture, buffer: Buffer.from('replaced') }),
    ).rejects.toMatchObject({ code: 'EEXIST' });
    const result = await storage.retrieve(key);
    expect(result?.size).toBe(fixture.buffer.length);
    if (!result) throw new Error('Missing test file');
    await expect(buffer(result.stream)).resolves.toEqual(fixture.buffer);
    await storage.remove(key);
    await storage.remove(key);
    await expect(storage.retrieve(key)).resolves.toBeNull();
  });

  it('rejects traversal and avoids reading or overwriting a symlink target', async () => {
    const root = join(directory, 'evidence');
    const outside = join(directory, 'outside');
    const key = randomUUID();
    await mkdir(root, { mode: 0o700 });
    await writeFile(outside, 'private fixture');
    await symlink(outside, join(root, key));

    await expect(storage.store('../outside', fixture)).rejects.toThrow(
      'Invalid evidence storage identifier',
    );
    await expect(storage.retrieve(outside)).resolves.toBeNull();
    await expect(storage.remove('../outside')).rejects.toThrow(
      'Invalid evidence storage identifier',
    );
    await expect(storage.retrieve(key)).resolves.toBeNull();
    await expect(storage.store(key, fixture)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    await expect(readFile(outside, 'utf8')).resolves.toBe('private fixture');
  });

  it('uses a temporary root in tests even when a development directory is configured', async () => {
    storage = new LocalEvidenceStorage({ testing: true, directory });
    const key = randomUUID();
    await storage.store(key, fixture);
    await expect(readdir(directory)).resolves.toEqual([]);
    await storage.onModuleDestroy();
    await expect(storage.retrieve(key)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
