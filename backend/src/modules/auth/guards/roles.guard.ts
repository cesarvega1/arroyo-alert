import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

import type { CanActivate, ExecutionContext } from '@nestjs/common';

import { Reflector } from '@nestjs/core';

import { AuthorizationService } from '../services/authorization.service.js';

import { ROLES_KEY } from '../constants/auth-metadata.constant.js';

import type { RoleName } from '../../roles/enums/role-name.enum.js';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,

    private readonly authorizationService: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<readonly RoleName[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles === undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }

    const authorization =
      request.authorization ??
      (await this.authorizationService.getAuthorizationContext(
        request.user.roleId,
      ));

    request.authorization = authorization;

    const hasRequiredRole = this.authorizationService.hasAnyRole(
      authorization,
      requiredRoles,
    );

    if (!hasRequiredRole) {
      throw new ForbiddenException('Access denied');
    }

    return true;
  }
}
