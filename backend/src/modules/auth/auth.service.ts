import {
  Injectable,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  UnauthorizedException,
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

import { registerSchema } from './dto/register.dto.js';
import { loginSchema } from './dto/login.dto.js';
import type { LoginResponseDto } from './dto/login-response.dto.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,

    private readonly passwordService: PasswordService,

    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,

    private readonly tokenService: TokenService,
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

  async login(input: unknown): Promise<LoginResponseDto> {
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

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: this.tokenService.getAccessTokenExpiration(),
      user: toUserResponse(user),
    };
  }
}
