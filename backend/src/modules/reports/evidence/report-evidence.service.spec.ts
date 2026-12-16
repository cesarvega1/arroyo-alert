import {
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReportEvidence } from '../entities/report-evidence.entity.js';
import type { ReportAccessPolicy } from '../report-access.policy.js';
import type { EvidenceImageService } from './evidence-image.service.js';
import type { EvidenceStorage } from './evidence-storage.js';
import { ReportEvidenceService } from './report-evidence.service.js';

const user = { id: 'owner-id', roleId: 'role-id' };
const reportId = 'report-id';
const image = {
  buffer: Buffer.from('fixture'),
  mimeType: 'image/png' as const,
};

describe('ReportEvidenceService file compensation', () => {
  const manager = {
    countBy: vi.fn(),
    save: vi.fn<
      (
        entity: unknown,
        values: Partial<ReportEvidence>,
      ) => Promise<ReportEvidence>
    >(),
    findOneBy: vi.fn(),
  };
  const transaction = vi.fn();
  const store = vi.fn();
  const remove = vi.fn();
  const service = new ReportEvidenceService(
    { manager, transaction } as unknown as DataSource,
    {
      assertCanUpdate: vi.fn(),
      findEditable: vi.fn(),
    } as unknown as ReportAccessPolicy,
    {
      process: vi.fn().mockResolvedValue(image),
    } as unknown as EvidenceImageService,
    { store, remove, retrieve: vi.fn() } as EvidenceStorage,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    manager.countBy.mockResolvedValue(0);
    remove.mockResolvedValue(undefined);
    manager.save.mockImplementation(
      async (_entity, values) =>
        ({ ...values, createdAt: new Date(0) }) as ReportEvidence,
    );
    manager.findOneBy.mockResolvedValue(null);
    transaction.mockImplementation(
      (
        _isolation: string,
        callback: (manager: EntityManager) => Promise<unknown>,
      ) => callback(manager as unknown as EntityManager),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs a safe operational error if failure compensation cannot remove the file', async () => {
    const log = vi.spyOn(Logger.prototype, 'error');
    manager.save.mockRejectedValueOnce(new Error('private database details'));
    remove.mockRejectedValueOnce(new Error('private storage path'));
    await expect(
      service.upload(user, reportId, undefined),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(remove).toHaveBeenCalledWith(store.mock.calls[0][0]);
    expect(log).toHaveBeenCalledWith(
      'Uncommitted evidence cleanup failed; reconciliation is required',
    );
  });

  it('keeps the file when the transaction reached commit and its outcome remains uncertain', async () => {
    const log = vi.spyOn(Logger.prototype, 'error');
    transaction.mockImplementationOnce(
      async (
        _isolation: string,
        callback: (manager: EntityManager) => Promise<unknown>,
      ) => {
        await callback(manager as unknown as EntityManager);
        throw new Error('Commit connection lost');
      },
    );
    await expect(
      service.upload(user, reportId, undefined),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(manager.findOneBy).toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      'Evidence commit could not be confirmed; reconciliation is required',
    );
  });

  it('compensates a finished file write when the request was cancelled during storage', async () => {
    const cancellation = new AbortController();
    const cause = new BadRequestException('Evidence upload was interrupted');
    store.mockImplementationOnce(async () => {
      cancellation.abort(cause);
    });

    await expect(
      service.upload(user, reportId, undefined, cancellation.signal),
    ).rejects.toBe(cause);
    expect(transaction).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith(store.mock.calls[0][0]);
  });

  it('rejects inside the transaction and compensates if cancellation happened during insertion', async () => {
    const cancellation = new AbortController();
    const cause = new BadRequestException('Evidence upload was interrupted');
    manager.save.mockImplementationOnce(async (_entity, values) => {
      cancellation.abort(cause);
      return { ...values, createdAt: new Date(0) } as ReportEvidence;
    });

    await expect(
      service.upload(user, reportId, undefined, cancellation.signal),
    ).rejects.toBe(cause);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOneBy).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith(store.mock.calls[0][0]);
  });

  it('preserves bytes and returns recorded metadata when a failed commit acknowledgement can be reconciled', async () => {
    transaction.mockImplementationOnce(
      async (
        _isolation: string,
        callback: (manager: EntityManager) => Promise<unknown>,
      ) => {
        manager.findOneBy.mockResolvedValueOnce(
          await callback(manager as unknown as EntityManager),
        );
        throw new Error('Acknowledgement lost');
      },
    );

    await expect(
      service.upload(user, reportId, undefined),
    ).resolves.toMatchObject({
      reportId,
      fileSize: String(image.buffer.length),
      mimeType: image.mimeType,
    });
    expect(remove).not.toHaveBeenCalled();
  });
});
