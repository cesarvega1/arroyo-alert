import 'reflect-metadata';

import { Reflector } from '@nestjs/core';

import { describe, expect, it } from 'vitest';

import { Permissions } from './permissions.decorator.js';

import { PERMISSIONS_KEY } from '../constants/auth-metadata.constant.js';

import { PermissionName } from '../../permissions/enums/permission-name.enum.js';

describe('Permissions Decorator', () => {
  const reflector = new Reflector();

  class MockController {
    @Permissions(PermissionName.USERS_READ)
    usersRoute(this: void): void {}

    @Permissions(PermissionName.REPORTS_MODERATE, PermissionName.REPORTS_VERIFY)
    moderationRoute(this: void): void {}

    @Permissions()
    emptyRoute(this: void): void {}

    unrestrictedRoute(this: void): void {}
  }

  @Permissions(PermissionName.USERS_READ)
  class UsersController {
    defaultRoute(this: void): void {}

    @Permissions(PermissionName.USERS_UPDATE)
    updateRoute(this: void): void {}
  }

  it('should be defined', () => {
    expect(Permissions).toBeDefined();
  });

  it('should assign a single required permission', () => {
    const metadata = reflector.get<PermissionName[]>(
      PERMISSIONS_KEY,
      MockController.prototype.usersRoute,
    );

    expect(metadata).toEqual([PermissionName.USERS_READ]);
  });

  it('should assign multiple required permissions', () => {
    const metadata = reflector.get<PermissionName[]>(
      PERMISSIONS_KEY,
      MockController.prototype.moderationRoute,
    );

    expect(metadata).toEqual([
      PermissionName.REPORTS_MODERATE,
      PermissionName.REPORTS_VERIFY,
    ]);
  });

  it('should preserve empty permission requirements', () => {
    const metadata = reflector.get<PermissionName[]>(
      PERMISSIONS_KEY,
      MockController.prototype.emptyRoute,
    );

    expect(metadata).toEqual([]);
  });

  it('should not assign metadata to undecorated methods', () => {
    const metadata = reflector.get<PermissionName[]>(
      PERMISSIONS_KEY,
      MockController.prototype.unrestrictedRoute,
    );

    expect(metadata).toBeUndefined();
  });

  it('should assign permission metadata to controllers', () => {
    const metadata = reflector.get<PermissionName[]>(
      PERMISSIONS_KEY,
      UsersController,
    );

    expect(metadata).toEqual([PermissionName.USERS_READ]);
  });

  it('should inherit permission requirements from the controller', () => {
    const metadata = reflector.getAllAndOverride<PermissionName[]>(
      PERMISSIONS_KEY,
      [UsersController.prototype.defaultRoute, UsersController],
    );

    expect(metadata).toEqual([PermissionName.USERS_READ]);
  });

  it('should prioritize method-level permission requirements', () => {
    const metadata = reflector.getAllAndOverride<PermissionName[]>(
      PERMISSIONS_KEY,
      [UsersController.prototype.updateRoute, UsersController],
    );

    expect(metadata).toEqual([PermissionName.USERS_UPDATE]);
  });

  it('should return undefined when no permission requirements exist', () => {
    const metadata = reflector.getAllAndOverride<PermissionName[]>(
      PERMISSIONS_KEY,
      [MockController.prototype.unrestrictedRoute, MockController],
    );

    expect(metadata).toBeUndefined();
  });
});
