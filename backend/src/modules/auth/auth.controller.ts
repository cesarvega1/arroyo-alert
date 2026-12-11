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

import {
  ApiTags,
  ApiOperation,
  ApiBody,
  ApiResponse,
  ApiBearerAuth,
  ApiHeader,
  ApiSecurity,
  ApiExtraModels,
  getSchemaPath,
} from '@nestjs/swagger';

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

import { RegisterRequestDoc } from './docs/register-request.doc.js';

import { LoginRequestDoc } from './docs/login-request.doc.js';

import { LoginResponseDoc } from './docs/login-response.doc.js';

import { AuthenticatedUserDoc } from './docs/authenticated-user.doc.js';

import { UserResponseDoc } from '../users/docs/user-response.doc.js';

import { HttpErrorDoc } from '../../common/docs/http-error.doc.js';

import { ValidationErrorDoc } from '../../common/docs/validation-error.doc.js';

import {
  REFRESH_TOKEN_COOKIE,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
} from './constants/auth-cookie.constant.js';

@ApiTags('Authentication')
@ApiExtraModels(HttpErrorDoc, ValidationErrorDoc)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,

    private readonly configService: ConfigService,
  ) {}

  @ApiOperation({
    summary: 'Register a citizen',
    description: 'Creates a new user account with the CITIZEN role.',
  })
  @ApiBody({
    type: RegisterRequestDoc,
    required: true,
  })
  @ApiResponse({
    status: 201,
    description: 'Citizen successfully registered.',
    type: UserResponseDoc,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid registration data or malformed JSON.',
    schema: {
      oneOf: [
        {
          $ref: getSchemaPath(ValidationErrorDoc),
        },
        {
          $ref: getSchemaPath(HttpErrorDoc),
        },
      ],
    },
  })
  @ApiResponse({
    status: 409,
    description: 'Email already registered.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 500,
    description: 'Registration is currently unavailable.',
    type: HttpErrorDoc,
  })
  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() input: unknown): Promise<UserResponseDto> {
    return this.authService.register(input);
  }

  @ApiOperation({
    summary: 'Authenticate a user',
    description:
      'Validates credentials, returns a JWT access token, and creates a refresh token session using an HttpOnly cookie.',
  })
  @ApiHeader({
    name: CSRF_HEADER,
    description: 'Required CSRF protection header.',
    required: true,
    schema: {
      type: 'string',
      enum: [CSRF_HEADER_VALUE],
    },
  })
  @ApiBody({
    type: LoginRequestDoc,
    required: true,
  })
  @ApiResponse({
    status: 200,
    description: 'User successfully authenticated.',
    type: LoginResponseDoc,
    headers: {
      'Set-Cookie': {
        description:
          'HttpOnly refresh token session cookie with SameSite=Strict. Secure is enabled in production.',
        schema: {
          type: 'string',
        },
      },
      'Cache-Control': {
        description: 'Prevents caching of authentication responses.',
        schema: {
          type: 'string',
          example: 'no-store',
        },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid login data or malformed JSON.',
    schema: {
      oneOf: [
        {
          $ref: getSchemaPath(ValidationErrorDoc),
        },
        {
          $ref: getSchemaPath(HttpErrorDoc),
        },
      ],
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Invalid credentials.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 403,
    description: 'Invalid CSRF protection header.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests.',
    type: HttpErrorDoc,
  })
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

  @ApiOperation({
    summary: 'Refresh an authenticated session',
    description:
      'Rotates the current refresh token and issues a new JWT access token. The browser must provide the HttpOnly session cookie.',
  })
  @ApiSecurity('refresh-cookie')
  @ApiHeader({
    name: CSRF_HEADER,
    description: 'Required CSRF protection header.',
    required: true,
    schema: {
      type: 'string',
      enum: [CSRF_HEADER_VALUE],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Session successfully refreshed.',
    type: LoginResponseDoc,
    headers: {
      'Set-Cookie': {
        description: 'Rotated HttpOnly refresh token session cookie.',
        schema: {
          type: 'string',
        },
      },
      'Cache-Control': {
        description: 'Prevents caching of authentication responses.',
        schema: {
          type: 'string',
          example: 'no-store',
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Missing, invalid, expired, or revoked refresh token.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 403,
    description: 'Invalid CSRF protection header.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests.',
    type: HttpErrorDoc,
  })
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

  @ApiOperation({
    summary: 'Terminate an authenticated session',
    description:
      'Revokes the refresh token session when present and clears the session cookie. The operation is idempotent. Previously issued access tokens remain valid until expiration if the account remains active.',
  })
  @ApiHeader({
    name: CSRF_HEADER,
    description: 'Required CSRF protection header.',
    required: true,
    schema: {
      type: 'string',
      enum: [CSRF_HEADER_VALUE],
    },
  })
  @ApiResponse({
    status: 204,
    description: 'Session successfully terminated.',
    headers: {
      'Set-Cookie': {
        description: 'Clears the refresh token cookie.',
        schema: {
          type: 'string',
        },
      },
      'Cache-Control': {
        description: 'Prevents caching of authentication responses.',
        schema: {
          type: 'string',
          example: 'no-store',
        },
      },
    },
  })
  @ApiResponse({
    status: 403,
    description: 'Invalid CSRF protection header.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 429,
    description: 'Too many requests.',
    type: HttpErrorDoc,
  })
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

  @ApiOperation({
    summary: 'Retrieve the authenticated user profile',
    description:
      'Returns the current authenticated user identity. Requires a valid access token, an active account, and the users.read_own permission.',
  })
  @ApiBearerAuth('access-token')
  @ApiResponse({
    status: 200,
    description: 'Authenticated user profile.',
    type: AuthenticatedUserDoc,
  })
  @ApiResponse({
    status: 401,
    description:
      'Missing, invalid, or expired access token, or inactive account.',
    type: HttpErrorDoc,
  })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions.',
    type: HttpErrorDoc,
  })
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
