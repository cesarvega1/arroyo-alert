import { ApiProperty } from '@nestjs/swagger';

import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';

export class AuthenticatedUserDoc implements AuthenticatedUser {
  @ApiProperty({
    description: 'Authenticated user identifier.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  readonly id!: string;

  @ApiProperty({
    description: 'Current role identifier.',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  readonly roleId!: string;

  @ApiProperty({
    description: 'Authenticated user full name.',
    example: 'Example Citizen',
  })
  readonly fullName!: string;

  @ApiProperty({
    description: 'Authenticated user email.',
    format: 'email',
    example: 'citizen@example.com',
  })
  readonly email!: string;

  @ApiProperty({
    description: 'Current account status.',
    example: true,
  })
  readonly isActive!: boolean;
}
