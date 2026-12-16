import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { defer, lastValueFrom, Observable, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { deferred } from '../../../../test/helpers/deferred.js';
import {
  MAX_CONCURRENT_EVIDENCE_UPLOADS,
  MAX_EVIDENCE_REQUEST_BYTES,
} from './evidence.constants.js';
import { EvidenceUploadInterceptor } from './evidence-upload.interceptor.js';
import type { EvidenceUploadRequest } from './evidence-upload.interceptor.js';

function traffic(contentLength?: string) {
  const request = Object.assign(new PassThrough(), {
    header: () => contentLength,
  });
  const response = Object.assign(new EventEmitter(), {
    writableFinished: false,
    destroyed: false,
  });
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  return { request, response, context };
}

describe('EvidenceUploadInterceptor', () => {
  it('returns 413 without invoking the parser when the declared body is too large', async () => {
    const multipart = { intercept: vi.fn() };
    const interceptor = new EvidenceUploadInterceptor(multipart);
    const { context } = traffic(String(MAX_EVIDENCE_REQUEST_BYTES + 1));

    await expect(
      lastValueFrom(interceptor.intercept(context, { handle: vi.fn() })),
    ).rejects.toMatchObject({ status: 413 });
    expect(multipart.intercept).not.toHaveBeenCalled();
  });

  it('holds the upload slot after a 413 until the multipart parser settles', async () => {
    const parserReady = deferred<void>();
    const completeParser = deferred<void>();
    const multipart = {
      intercept: vi.fn(
        async (context: ExecutionContext, handler: CallHandler) => {
          context.switchToHttp().getRequest<PassThrough>().resume();
          if (
            multipart.intercept.mock.calls.length ===
            MAX_CONCURRENT_EVIDENCE_UPLOADS
          )
            parserReady.resolve();
          await completeParser.promise;
          return handler.handle();
        },
      ),
    };
    const process = vi.fn(() => of('parsed'));
    const handler = { handle: () => defer(process) };
    const interceptor = new EvidenceUploadInterceptor(multipart);
    const sessions = Array.from(
      { length: MAX_CONCURRENT_EVIDENCE_UPLOADS },
      () => traffic(),
    );
    // Attach rejection handlers before writing, so the runner observes every request result.
    const outcomes = sessions.map(({ context }) =>
      lastValueFrom(interceptor.intercept(context, handler)).catch(
        (error: unknown) => error,
      ),
    );
    await parserReady.promise;
    sessions[0].request.write(Buffer.alloc(MAX_EVIDENCE_REQUEST_BYTES + 1));
    await expect(outcomes[0]).resolves.toMatchObject({ status: 413 });
    sessions[0].response.emit('finish');
    await expect(
      lastValueFrom(interceptor.intercept(traffic().context, handler)),
    ).rejects.toMatchObject({ status: 429 });
    expect(process).not.toHaveBeenCalled();

    for (const session of sessions.slice(1)) session.request.end();
    completeParser.resolve();
    await expect(Promise.all(outcomes.slice(1))).resolves.toEqual([
      'parsed',
      'parsed',
      'parsed',
    ]);
    expect(process).toHaveBeenCalledTimes(3);
    const replacement = traffic();
    const result = lastValueFrom(
      interceptor.intercept(replacement.context, handler),
    );
    replacement.request.end();
    await expect(result).resolves.toBe('parsed');
    await interceptor.onModuleDestroy();
  });

  it('cancels a disconnected upload but waits for the handler before shutdown completes', async () => {
    const entered = deferred<void>();
    const completeHandler = deferred<string>();
    const session = traffic();
    const parser = {
      intercept: (_context: ExecutionContext, handler: CallHandler) => {
        session.request.resume();
        return handler.handle();
      },
    };
    const handler = {
      handle: () =>
        new Observable<string>((subscriber) => {
          entered.resolve();
          void completeHandler.promise.then((value) => {
            subscriber.next(value);
            subscriber.complete();
          });
        }),
    };
    const interceptor = new EvidenceUploadInterceptor(parser);
    const result = lastValueFrom(
      interceptor.intercept(session.context, handler),
    ).catch((error: unknown) => error);
    session.request.end();
    await entered.promise;
    session.response.emit('close');
    expect(
      (session.request as unknown as EvidenceUploadRequest).evidenceSignal
        .aborted,
    ).toBe(true);
    await expect(result).resolves.toMatchObject({ status: 400 });
    let drained = false;
    const shutdown = interceptor.onModuleDestroy().then(() => {
      drained = true;
    });
    await expect(
      lastValueFrom(interceptor.intercept(traffic().context, handler)),
    ).rejects.toMatchObject({ status: 503 });
    expect(drained).toBe(false);
    completeHandler.resolve('finished');
    await shutdown;
    expect(drained).toBe(true);
    expect(session.response.listenerCount('close')).toBe(0);
  });

  it('aborts parsing when the consumer unsubscribes before the body arrives', async () => {
    const session = traffic();
    const started = deferred<void>();
    const completeParser = deferred<void>();
    const handle = vi.fn(() => of('parsed'));
    const interceptor = new EvidenceUploadInterceptor({
      intercept: async () => {
        started.resolve();
        await completeParser.promise;
        return defer(handle);
      },
    });
    const subscription = interceptor
      .intercept(session.context, { handle })
      .subscribe();
    await started.promise;
    subscription.unsubscribe();
    expect(session.request.destroyed).toBe(true);
    expect(
      (session.request as unknown as EvidenceUploadRequest).evidenceSignal
        .aborted,
    ).toBe(true);
    completeParser.resolve();
    await interceptor.onModuleDestroy();
    expect(handle).not.toHaveBeenCalled();
  });
});
