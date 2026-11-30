import {
  Injectable,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { UsersService } from '../users/users.service.js';

import { toUserResponse } from '../users/dto/user-response.dto.js';

import type { UserResponseDto } from '../users/dto/user-response.dto.js';

import { Role } from '../roles/entities/role.entity.js';
import { RoleName } from '../roles/enums/role-name.enum.js';

import { PasswordService } from './services/password.service.js';
import { TokenService } from './services/token.service.js';
import { RefreshTokenService } from './services/refresh-token.service.js';

import { registerSchema } from './dto/register.dto.js';
import { loginSchema } from './dto/login.dto.js';

import type { AuthenticationResult } from './interfaces/authentication-result.interface.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,

    private readonly passwordService: PasswordService,

    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,

    private readonly tokenService: TokenService,

    private readonly refreshTokenService: RefreshTokenService,
  ) {}

  async register(input: unknown): Promise<UserResponseDto> {
    const result = registerSchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(
        result.error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      );
    }

    const { fullName, email, password } = result.data;

    const existingUser = await this.usersService.findByEmail(email);

    if (existingUser) {
      throw new ConflictException('Email already registered');
    }

    const citizenRole = await this.roleRepository.findOneBy({
      name: RoleName.CITIZEN,
    });

    if (!citizenRole) {
      throw new InternalServerErrorException(
        'Registration is currently unavailable',
      );
    }

    const passwordHash = await this.passwordService.hash(password);

    return this.usersService.create({
      fullName,
      email,
      passwordHash,
      roleId: citizenRole.id,
    });
  }

  async login(input: unknown): Promise<AuthenticationResult> {
    const result = loginSchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(
        result.error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      );
    }

    const { email, password } = result.data;

    const user = await this.usersService.findByEmailWithCredentials(email);

    if (!user) {
      await this.passwordService.verifyDummy(password);

      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await this.passwordService.verify(
      password,
      user.passwordHash,
    );

    if (!isPasswordValid || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const accessToken = await this.tokenService.generateAccessToken(user.id);

    const session = await this.refreshTokenService.createSession(user.id);

    return {
      response: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: this.tokenService.getAccessTokenExpiration(),
        user: toUserResponse(user),
      },
      session,
    };
  }

  async refresh(refreshToken: string): Promise<AuthenticationResult> {
    const session = await this.refreshTokenService.rotateToken(refreshToken);

    try {
      const user = await this.usersService.findById(session.userId);

      if (!user.isActive) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      const accessToken = await this.tokenService.generateAccessToken(user.id);

      return {
        response: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: this.tokenService.getAccessTokenExpiration(),
          user,
        },
        session: {
          refreshToken: session.refreshToken,
          expiresAt: session.expiresAt,
          familyId: session.familyId,
        },
      };
    } catch (error: unknown) {
      await this.refreshTokenService.revokeSession(session.refreshToken);

      if (error instanceof NotFoundException) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      throw error;
    }
  }

  async logout(refreshToken: string): Promise<void> {
    await this.refreshTokenService.revokeSession(refreshToken);
  }
}
