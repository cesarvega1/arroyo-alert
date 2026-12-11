import 'reflect-metadata';

import { Reflector } from '@nestjs/core';

import { describe, expect, it } from 'vitest';

import { Roles } from './roles.decorator.js';

import { ROLES_KEY } from '../constants/auth-metadata.constant.js';

import { RoleName } from '../../roles/enums/role-name.enum.js';

describe('Roles Decorator', () => {
  const reflector = new Reflector();

  class MockController {
    @Roles(RoleName.ADMIN)
    adminRoute(this: void): void {}

    @Roles(RoleName.ADMIN, RoleName.MODERATOR)
    staffRoute(this: void): void {}

    @Roles()
    emptyRoute(this: void): void {}

    unrestrictedRoute(this: void): void {}
  }

  @Roles(RoleName.ADMIN)
  class AdminController {
    defaultRoute(this: void): void {}

    @Roles(RoleName.MODERATOR)
    moderatorRoute(this: void): void {}
  }

  it('should be defined', () => {
    expect(Roles).toBeDefined();
  });

  it('should assign a single required role', () => {
    const metadata = reflector.get<RoleName[]>(
      ROLES_KEY,
      MockController.prototype.adminRoute,
    );

    expect(metadata).toEqual([RoleName.ADMIN]);
  });

  it('should assign multiple required roles', () => {
    const metadata = reflector.get<RoleName[]>(
      ROLES_KEY,
      MockController.prototype.staffRoute,
    );

    expect(metadata).toEqual([RoleName.ADMIN, RoleName.MODERATOR]);
  });

  it('should preserve empty role requirements', () => {
    const metadata = reflector.get<RoleName[]>(
      ROLES_KEY,
      MockController.prototype.emptyRoute,
    );

    expect(metadata).toEqual([]);
  });

  it('should not assign metadata to undecorated methods', () => {
    const metadata = reflector.get<RoleName[]>(
      ROLES_KEY,
      MockController.prototype.unrestrictedRoute,
    );

    expect(metadata).toBeUndefined();
  });

  it('should assign role metadata to controllers', () => {
    const metadata = reflector.get<RoleName[]>(ROLES_KEY, AdminController);

    expect(metadata).toEqual([RoleName.ADMIN]);
  });

  it('should inherit role requirements from the controller', () => {
    const metadata = reflector.getAllAndOverride<RoleName[]>(ROLES_KEY, [
      AdminController.prototype.defaultRoute,
      AdminController,
    ]);

    expect(metadata).toEqual([RoleName.ADMIN]);
  });

  it('should prioritize method-level role requirements', () => {
    const metadata = reflector.getAllAndOverride<RoleName[]>(ROLES_KEY, [
      AdminController.prototype.moderatorRoute,
      AdminController,
    ]);

    expect(metadata).toEqual([RoleName.MODERATOR]);
  });

  it('should return undefined when no role requirements exist', () => {
    const metadata = reflector.getAllAndOverride<RoleName[]>(ROLES_KEY, [
      MockController.prototype.unrestrictedRoute,
      MockController,
    ]);

    expect(metadata).toBeUndefined();
  });
});
