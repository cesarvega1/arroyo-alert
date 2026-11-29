import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';

import { User } from './entities/user.entity.js';

import { createUserSchema } from './dto/create-user.dto.js';

import { updateUserSchema } from './dto/update-user.dto.js';

import { toUserResponse } from './dto/user-response.dto.js';

import type { UserResponseDto } from './dto/user-response.dto.js';

import { normalizeEmail } from './utils/normalize-email.util.js';

import { z } from 'zod';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async create(input: unknown): Promise<UserResponseDto> {
    const result = createUserSchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }

    const data = result.data;

    const existingUser = await this.userRepository.findOneBy({
      email: data.email,
    });

    if (existingUser) {
      throw new ConflictException('Email already registered');
    }

    try {
      const user = this.userRepository.create(data);
      const savedUser = await this.userRepository.save(user);

      return toUserResponse(savedUser);
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async findAll(): Promise<UserResponseDto[]> {
    const users = await this.userRepository.find({
      order: {
        createdAt: 'DESC',
      },
    });

    return users.map(toUserResponse);
  }

  async findById(id: string): Promise<UserResponseDto> {
    const user = await this.findEntityById(id);

    return toUserResponse(user);
  }

  async findByEmail(email: string): Promise<UserResponseDto | null> {
    const normalizedEmail = normalizeEmail(email);

    const result = z.email().max(254).safeParse(normalizedEmail);

    if (!result.success) {
      throw new BadRequestException('Invalid email address');
    }

    const user = await this.userRepository.findOneBy({
      email: result.data,
    });

    return user ? toUserResponse(user) : null;
  }

  async findByEmailWithCredentials(email: string): Promise<User | null> {
    const result = z
      .string()
      .transform(normalizeEmail)
      .pipe(z.email().max(254))
      .safeParse(email);

    if (!result.success) {
      throw new BadRequestException('Invalid email address');
    }

    return this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', {
        email: result.data,
      })
      .getOne();
  }

  async update(id: string, input: unknown): Promise<UserResponseDto> {
    const result = updateUserSchema.safeParse(input);

    if (!result.success) {
      throw new BadRequestException(result.error.issues);
    }

    const user = await this.findEntityById(id);
    const data = result.data;

    if (data.email && data.email !== user.email) {
      const existingUser = await this.userRepository.findOneBy({
        email: data.email,
      });

      if (existingUser && existingUser.id !== user.id) {
        throw new ConflictException('Email already registered');
      }
    }

    try {
      this.userRepository.merge(user, data);

      const updatedUser = await this.userRepository.save(user);

      return toUserResponse(updatedUser);
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  private async findEntityById(id: string): Promise<User> {
    if (!z.uuid().safeParse(id).success) {
      throw new BadRequestException('Invalid user ID');
    }

    const user = await this.userRepository.findOneBy({ id });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  private handleDatabaseError(error: unknown): never {
    if (error instanceof QueryFailedError) {
      const driverError = error.driverError as {
        code?: string;
        constraint?: string;
      };

      if (
        driverError.code === '23505' &&
        driverError.constraint === 'UQ_97672ac88f789774dd47f7c8be3'
      ) {
        throw new ConflictException('Email already registered');
      }

      if (
        driverError.code === '23503' &&
        driverError.constraint === 'FK_a2cecd1a3531c0b041e29ba46e1'
      ) {
        throw new BadRequestException('Invalid user role');
      }
    }

    throw error;
  }
}
