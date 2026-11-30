import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
  Header,
} from '@nestjs/common';

import { ThrottlerGuard } from '@nestjs/throttler';

import { AuthService } from './auth.service.js';

import type { UserResponseDto } from '../users/dto/user-response.dto.js';
import type { LoginResponseDto } from './dto/login-response.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() input: unknown): Promise<UserResponseDto> {
    return this.authService.register(input);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  async login(@Body() input: unknown): Promise<LoginResponseDto> {
    return this.authService.login(input);
  }
}
