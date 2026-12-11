import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
  Header,
  Headers,
  Req,
  Res,
  ForbiddenException,
  UnauthorizedException,
  Get,
} from '@nestjs/common';

import { CurrentUser } from './decorators/current-user.decorator.js';

import type { AuthenticatedUser } from './interfaces/authenticated-user.interface.js';

import { ConfigService } from '@nestjs/config';

import { ThrottlerGuard } from '@nestjs/throttler';

import type { Request, Response, CookieOptions } from 'express';

import { AuthService } from './auth.service.js';

import type { UserResponseDto } from '../users/dto/user-response.dto.js';

import type { LoginResponseDto } from './dto/login-response.dto.js';

import type { RefreshTokenResult } from './interfaces/refresh-token-result.interface.js';

import { Public } from './decorators/public.decorator.js';
import { Permissions } from './decorators/permissions.decorator.js';

import { PermissionName } from '../permissions/enums/permission-name.enum.js';

import {
  REFRESH_TOKEN_COOKIE,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from './constants/auth-cookie.constant.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,

    private readonly configService: ConfigService,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() input: unknown): Promise<UserResponseDto> {
    return this.authService.register(input);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  async login(
    @Body() input: unknown,

    @Headers(CSRF_HEADER)
    csrfHeader: string | undefined,

    @Res({ passthrough: true })
    response: Response,
  ): Promise<LoginResponseDto> {
    this.validateCsrfHeader(csrfHeader);

    const result = await this.authService.login(input);

    this.setRefreshTokenCookie(response, result.session);

    return result.response;
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  async refresh(
    @Req() request: Request,

    @Headers(CSRF_HEADER)
    csrfHeader: string | undefined,

    @Res({ passthrough: true })
    response: Response,
  ): Promise<LoginResponseDto> {
    this.validateCsrfHeader(csrfHeader);

    const refreshToken = this.getRefreshToken(request);

    if (!refreshToken) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    try {
      const result = await this.authService.refresh(refreshToken);

      this.setRefreshTokenCookie(response, result.session);

      return result.response;
    } catch (error: unknown) {
      if (error instanceof UnauthorizedException) {
        this.clearRefreshTokenCookie(response);
      }

      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  async logout(
    @Req() request: Request,

    @Headers(CSRF_HEADER)
    csrfHeader: string | undefined,

    @Res({ passthrough: true })
    response: Response,
  ): Promise<void> {
    this.validateCsrfHeader(csrfHeader);

    const refreshToken = this.getRefreshToken(request);

    if (refreshToken) {
      try {
        await this.authService.logout(refreshToken);
      } catch (error: unknown) {
        if (!(error instanceof UnauthorizedException)) {
          throw error;
        }
      }
    }

    this.clearRefreshTokenCookie(response);
  }

  @Permissions(PermissionName.USERS_READ_OWN)
  @Get('me')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  getMe(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  private getCookieOptions(): CookieOptions {
    const apiPrefix = this.configService
      .getOrThrow<string>('app.apiPrefix')
      .replace(/^\/+|\/+$/g, '');

    const environment = this.configService.getOrThrow<string>('NODE_ENV');

    return {
      httpOnly: true,
      secure: environment === 'production',
      sameSite: 'strict',
      path: `/${apiPrefix}/auth`,
    };
  }

  private setRefreshTokenCookie(
    response: Response,
    session: RefreshTokenResult,
  ): void {
    response.cookie(REFRESH_TOKEN_COOKIE, session.refreshToken, {
      ...this.getCookieOptions(),
      expires: session.expiresAt,
    });
  }

  private clearRefreshTokenCookie(response: Response): void {
    response.clearCookie(REFRESH_TOKEN_COOKIE, this.getCookieOptions());
  }

  private getRefreshToken(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, unknown> | undefined;

    const token = cookies?.[REFRESH_TOKEN_COOKIE];

    return typeof token === 'string' ? token : undefined;
  }

  private validateCsrfHeader(value: string | undefined): void {
    if (value !== CSRF_HEADER_VALUE) {
      throw new ForbiddenException('Invalid CSRF protection header');
    }
  }
}
