import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

import type { CanActivate, ExecutionContext } from '@nestjs/common';

import { Reflector } from '@nestjs/core';

import { AuthorizationService } from '../services/authorization.service.js';

import { PERMISSIONS_KEY } from '../constants/auth-metadata.constant.js';

import type { PermissionName } from '../../permissions/enums/permission-name.enum.js';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,

    private readonly authorizationService: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<
      readonly PermissionName[]
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    if (requiredPermissions === undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }

    if (requiredPermissions.length === 0) {
      throw new ForbiddenException('Access denied');
    }

    const authorization =
      request.authorization ??
      (await this.authorizationService.getAuthorizationContext(
        request.user.roleId,
      ));

    request.authorization = authorization;

    const hasRequiredPermissions = this.authorizationService.hasAllPermissions(
      authorization,
      requiredPermissions,
    );

    if (!hasRequiredPermissions) {
      throw new ForbiddenException('Access denied');
    }

    return true;
  }
}
