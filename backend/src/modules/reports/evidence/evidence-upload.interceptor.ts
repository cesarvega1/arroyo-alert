import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
  OnModuleDestroy,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { finished } from 'node:stream/promises';
import { lastValueFrom, Observable } from 'rxjs';

import {
  MAX_CONCURRENT_EVIDENCE_UPLOADS,
  MAX_EVIDENCE_BYTES,
  MAX_EVIDENCE_REQUEST_BYTES,
} from './evidence.constants.js';

export const EvidenceMultipartParser = FileInterceptor('file', {
  limits: { fileSize: MAX_EVIDENCE_BYTES, files: 1, fields: 0, parts: 1 },
});

export interface EvidenceUploadRequest extends Request {
  evidenceSignal: AbortSignal;
}

@Injectable()
export class EvidenceUploadInterceptor
  implements NestInterceptor, OnModuleDestroy
{
  private readonly active = new Map<
    AbortController,
    { stop(reason: unknown): void; work: Promise<void> }
  >();
  private shuttingDown = false;

  constructor(
    @Inject(EvidenceMultipartParser)
    private readonly multipart: NestInterceptor,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<EvidenceUploadRequest>();
    const response = context.switchToHttp().getResponse<Response>();

    return new Observable((subscriber) => {
      if (this.shuttingDown) {
        subscriber.error(
          new ServiceUnavailableException('Evidence uploads are shutting down'),
        );
        return;
      }
      if (
        Number(request.header('content-length')) > MAX_EVIDENCE_REQUEST_BYTES
      ) {
        subscriber.error(
          new PayloadTooLargeException(
            'Evidence request exceeds the upload limit',
          ),
        );
        return;
      }
      if (this.active.size >= MAX_CONCURRENT_EVIDENCE_UPLOADS) {
        subscriber.error(
          new HttpException(
            'Too many concurrent evidence uploads',
            HttpStatus.TOO_MANY_REQUESTS,
          ),
        );
        return;
      }

      const cancellation = new AbortController();
      request.evidenceSignal = cancellation.signal;
      const interrupted = new BadRequestException(
        'Evidence upload was interrupted',
      );
      const stop = (reason: unknown) => {
        if (!cancellation.signal.aborted) {
          cancellation.abort(reason);
          subscriber.error(reason);
        }
      };
      const stopReceiving = () => {
        if (!request.readableEnded && !request.destroyed) request.destroy();
      };
      const onClose = () => {
        if (!response.writableFinished) stop(interrupted);
        stopReceiving();
      };
      let received = 0;
      const count = (chunk: Buffer) => {
        received += chunk.length;
        if (received > MAX_EVIDENCE_REQUEST_BYTES) {
          stop(
            new PayloadTooLargeException(
              'Evidence request exceeds the upload limit',
            ),
          );
        }
      };

      // Attach the accounting listener without consuming data before Multer pipes the request.
      request.pause();
      request.on('data', count);
      response.once('close', onClose);
      response.once('finish', stopReceiving);
      const body = finished(request, { cleanup: true }).catch(() =>
        stop(interrupted),
      );
      if (response.destroyed && !response.writableFinished) onClose();
      let delivered = false;

      // This operation owns the slot even when the HTTP subscription ends early.
      const work = Promise.resolve().then(async () => {
        try {
          cancellation.signal.throwIfAborted();
          const handler = await this.multipart.intercept(context, next);
          await body;
          cancellation.signal.throwIfAborted();
          const result: unknown = await lastValueFrom(handler);
          if (!cancellation.signal.aborted) {
            delivered = true;
            subscriber.next(result);
            subscriber.complete();
          }
        } catch (error) {
          stop(error);
        } finally {
          await body;
          request.off('data', count);
          response.off('close', onClose);
          response.off('finish', stopReceiving);
          this.active.delete(cancellation);
        }
      });
      this.active.set(cancellation, { stop, work });

      return () => {
        if (!delivered && !cancellation.signal.aborted) {
          cancellation.abort(interrupted);
          stopReceiving();
        }
      };
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    const uploads = [...this.active.values()];
    const reason = new ServiceUnavailableException(
      'Evidence uploads are shutting down',
    );
    for (const upload of uploads) upload.stop(reason);
    await Promise.all(uploads.map(({ work }) => work));
  }
}
