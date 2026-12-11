import 'reflect-metadata';

import { UnauthorizedException } from '@nestjs/common';

import type { ExecutionContext } from '@nestjs/common';

import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';

import { describe, expect, it, vi } from 'vitest';

import { CurrentUser } from './current-user.decorator.js';

import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

type DecoratorFactory = (
  data: unknown,
  context: ExecutionContext,
) => AuthenticatedUser;

interface ParameterMetadata {
  factory: DecoratorFactory;
}

describe('CurrentUser Decorator', () => {
  const mockUser: AuthenticatedUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    roleId: '550e8400-e29b-41d4-a716-446655440001',
    fullName: 'Test Citizen',
    email: 'citizen@example.test',
    isActive: true,
  };

  class MockController {
    getProfile(@CurrentUser() user: AuthenticatedUser) {
      return user;
    }
  }

  function getFactory(): DecoratorFactory {
    const metadata = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      MockController,
      'getProfile',
    ) as Record<string, ParameterMetadata>;

    const parameter = Object.values(metadata)[0];

    if (!parameter) {
      throw new Error('CurrentUser metadata not found');
    }

    return parameter.factory;
  }

  function createContext(user?: AuthenticatedUser) {
    const request = {
      user,
    } as AuthenticatedRequest;

    return {
      switchToHttp: vi.fn().mockReturnValue({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
  }

  it('should be defined', () => {
    expect(CurrentUser).toBeDefined();
  });

  it('should register parameter metadata', () => {
    expect(getFactory()).toBeTypeOf('function');
  });

  it('should return the authenticated user', () => {
    const factory = getFactory();
    const context = createContext(mockUser);

    const result = factory(undefined, context);

    expect(result).toEqual(mockUser);
  });

  it('should return the original authenticated user reference', () => {
    const factory = getFactory();
    const context = createContext(mockUser);

    expect(factory(undefined, context)).toBe(mockUser);
  });

  it('should return the authenticated user identifier', () => {
    const factory = getFactory();
    const context = createContext(mockUser);

    expect(factory(undefined, context).id).toBe(mockUser.id);
  });

  it('should preserve the authenticated user role', () => {
    const factory = getFactory();
    const context = createContext(mockUser);

    expect(factory(undefined, context).roleId).toBe(mockUser.roleId);
  });

  it('should reject requests without an authenticated user', () => {
    const factory = getFactory();
    const context = createContext();

    expect(() => factory(undefined, context)).toThrow(UnauthorizedException);
  });

  it('should return the expected authentication error message', () => {
    const factory = getFactory();
    const context = createContext();

    expect(() => factory(undefined, context)).toThrow(
      'Authentication required',
    );
  });

  it('should not expose sensitive authentication properties', () => {
    const factory = getFactory();
    const context = createContext(mockUser);

    const result = factory(undefined, context);

    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('refreshTokens');
    expect(result).not.toHaveProperty('accessToken');
  });
});
