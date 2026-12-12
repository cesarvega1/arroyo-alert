import { ApiProperty } from '@nestjs/swagger';

import type { UserResponseDto } from '../dto/user-response.dto.js';

export class UserResponseDoc implements UserResponseDto {
  @ApiProperty({
    description: 'Unique user identifier.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  id!: string;

  @ApiProperty({
    description: 'Assigned role identifier.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  roleId!: string;

  @ApiProperty({
    description: 'User full name.',
    example: 'Example Citizen',
  })
  fullName!: string;

  @ApiProperty({
    description: 'Registered email address.',
    format: 'email',
    example: 'citizen@example.com',
  })
  email!: string;

  @ApiProperty({
    description: 'Whether the account is active.',
    example: true,
  })
  isActive!: boolean;

  @ApiProperty({
    description: 'Account creation timestamp.',
    type: String,
    format: 'date-time',
    example: '2026-12-11T12:00:00.000Z',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'Last account update timestamp.',
    type: String,
    format: 'date-time',
    example: '2026-12-11T12:00:00.000Z',
  })
  updatedAt!: Date;
}
