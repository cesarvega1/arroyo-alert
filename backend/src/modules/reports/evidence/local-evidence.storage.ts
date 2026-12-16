import { Logger } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { constants } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  rm,
  unlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';

import type { EvidenceImage } from './evidence-image.service.js';
import type { EvidenceStorage } from './evidence-storage.js';

const storageKeySchema = z.uuidv4();

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export class LocalEvidenceStorage
  implements EvidenceStorage, OnApplicationShutdown
{
  private readonly logger = new Logger(LocalEvidenceStorage.name);
  private root?: Promise<string>;

  constructor(
    private readonly options: { testing: boolean; directory?: string },
  ) {}

  async store(key: string, file: EvidenceImage): Promise<void> {
    const path = await this.resolveKey(key);
    const handle = await open(
      path,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    try {
      try {
        await handle.writeFile(file.buffer);
        await handle.sync();
      } finally {
        await handle.close();
      }
    } catch (error) {
      try {
        await this.remove(key);
      } catch {
        this.logger.error(
          'Partial evidence file cleanup failed; reconciliation is required',
        );
      }
      throw error;
    }
  }

  async retrieve(key: string) {
    if (!storageKeySchema.safeParse(key).success) return null;
    const path = await this.resolveKey(key);
    try {
      const entry = await lstat(path);
      if (!entry.isFile() || entry.nlink !== 1) return null;
      const handle = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = await handle.stat();
        if (
          stat.isFile() &&
          stat.nlink === 1 &&
          stat.dev === entry.dev &&
          stat.ino === entry.ino
        ) {
          return { stream: handle.createReadStream(), size: stat.size };
        }
      } catch (error) {
        await handle.close();
        throw error;
      }
      await handle.close();
      return null;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    const path = await this.resolveKey(key);
    try {
      await unlink(path);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.options.testing && this.root) {
      const ownedRoot = await this.root;
      await rm(ownedRoot, { recursive: true, force: true });
    }
  }

  private async resolveKey(key: string): Promise<string> {
    if (!storageKeySchema.safeParse(key).success) {
      throw new Error('Invalid evidence storage identifier');
    }
    this.root ??= this.initializeRoot().catch((error: unknown) => {
      this.root = undefined;
      throw error;
    });
    const root = await this.root;
    const path = resolve(root, key);
    const state = await lstat(root);
    if (
      dirname(path) !== root ||
      !state.isDirectory() ||
      (process.platform !== 'win32' && (state.mode & 0o077) !== 0)
    ) {
      throw new Error('Evidence path is outside the private storage directory');
    }
    return path;
  }

  private async initializeRoot(): Promise<string> {
    if (this.options.testing) {
      return realpath(await mkdtemp(join(tmpdir(), 'arroyo-alert-evidence-')));
    }
    const root = resolve(this.options.directory ?? 'uploads/report-evidence');
    await mkdir(root, { recursive: true, mode: 0o700 });
    const stat = await lstat(root);
    if (
      !stat.isDirectory() ||
      (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
    ) {
      throw new Error('Evidence storage must be a private directory');
    }
    return realpath(root);
  }
}
