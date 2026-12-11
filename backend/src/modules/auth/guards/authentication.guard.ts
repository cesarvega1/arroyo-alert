import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

import type { CanActivate, ExecutionContext } from '@nestjs/common';

import { Reflector } from '@nestjs/core';

import { TokenService } from '../services/token.service.js';

import { UsersService } from '../../users/users.service.js';

import { IS_PUBLIC_KEY } from '../constants/auth-metadata.constant.js';

import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,

    private readonly tokenService: TokenService,

    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic === true) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('Missing or invalid access token');
    }

    const payload = await this.tokenService.verifyAccessToken(token);

    try {
      const user = await this.usersService.findById(payload.sub);

      if (!user.isActive) {
        throw new UnauthorizedException('Invalid or expired access token');
      }

      request.user = {
        id: user.id,
        roleId: user.roleId,
        fullName: user.fullName,
        email: user.email,
        isActive: user.isActive,
      };

      return true;
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        throw new UnauthorizedException('Invalid or expired access token');
      }

      throw error;
    }
  }

  private extractTokenFromHeader(
    request: AuthenticatedRequest,
  ): string | undefined {
    const authorization = request.headers.authorization;

    if (typeof authorization !== 'string') {
      return undefined;
    }

    const match = /^Bearer +([^\s]+)$/i.exec(authorization);

    return match?.[1];
  }
}
