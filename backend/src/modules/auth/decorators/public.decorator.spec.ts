import 'reflect-metadata';

import { Reflector } from '@nestjs/core';

import { describe, expect, it } from 'vitest';

import { Public } from './public.decorator.js';

import { IS_PUBLIC_KEY } from '../constants/auth-metadata.constant.js';

describe('Public Decorator', () => {
  const reflector = new Reflector();

  class MockController {
    @Public()
    publicRoute(this: void): void {}

    protectedRoute(this: void): void {}
  }

  @Public()
  class PublicController {
    getResource(this: void): void {}
  }

  it('should be defined', () => {
    expect(Public).toBeDefined();
  });

  it('should assign public metadata to a method', () => {
    const metadata = reflector.get<boolean>(
      IS_PUBLIC_KEY,
      MockController.prototype.publicRoute,
    );

    expect(metadata).toBe(true);
  });

  it('should not assign public metadata to undecorated methods', () => {
    const metadata = reflector.get<boolean>(
      IS_PUBLIC_KEY,
      MockController.prototype.protectedRoute,
    );

    expect(metadata).toBeUndefined();
  });

  it('should assign public metadata to a controller', () => {
    const metadata = reflector.get<boolean>(IS_PUBLIC_KEY, PublicController);

    expect(metadata).toBe(true);
  });

  it('should resolve public metadata from the method', () => {
    const metadata = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      MockController.prototype.publicRoute,
      MockController,
    ]);

    expect(metadata).toBe(true);
  });

  it('should resolve public metadata from the controller', () => {
    const metadata = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      PublicController.prototype.getResource,
      PublicController,
    ]);

    expect(metadata).toBe(true);
  });

  it('should preserve protected routes by default', () => {
    const metadata = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      MockController.prototype.protectedRoute,
      MockController,
    ]);

    expect(metadata).toBeUndefined();
  });
});
