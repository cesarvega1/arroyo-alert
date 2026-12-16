import {
  HttpException,
  HttpStatus,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { finalize, merge, Observable, take } from 'rxjs';

import {
  MAX_CONCURRENT_EVIDENCE_UPLOADS,
  MAX_EVIDENCE_REQUEST_BYTES,
} from './evidence.constants.js';

@Injectable()
export class EvidenceUploadInterceptor implements NestInterceptor {
  private activeUploads = 0;

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    if (Number(request.header('content-length')) > MAX_EVIDENCE_REQUEST_BYTES) {
      throw new PayloadTooLargeException(
        'Evidence request exceeds the upload limit',
      );
    }
    if (this.activeUploads >= MAX_CONCURRENT_EVIDENCE_UPLOADS) {
      throw new HttpException(
        'Too many concurrent evidence uploads',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.activeUploads++;

    const byteLimit = new Observable<never>((subscriber) => {
      let bytes = 0;
      const countChunk = (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_EVIDENCE_REQUEST_BYTES) {
          subscriber.error(
            new PayloadTooLargeException(
              'Evidence request exceeds the upload limit',
            ),
          );
        }
      };
      // Multer starts the stream when its parser is attached.
      request.pause();
      request.on('data', countChunk);
      return () => {
        request.off('data', countChunk);
      };
    });

    return merge(byteLimit, next.handle()).pipe(
      take(1),
      finalize(() => {
        this.activeUploads--;
      }),
    );
  }
}
