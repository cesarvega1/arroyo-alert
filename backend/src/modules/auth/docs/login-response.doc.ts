import { ApiProperty } from '@nestjs/swagger';

import type { LoginResponseDto } from '../dto/login-response.dto.js';

import { UserResponseDoc } from '../../users/docs/user-response.doc.js';

export class LoginResponseDoc implements LoginResponseDto {
  @ApiProperty({
    description: 'Short-lived JWT access token.',
    example: '<access-token>',
  })
  accessToken!: string;

  @ApiProperty({
    description: 'Authorization scheme.',
    enum: ['Bearer'],
    example: 'Bearer',
  })
  tokenType!: 'Bearer';

  @ApiProperty({
    description: 'Access token lifetime in seconds.',
    example: 900,
    minimum: 60,
    maximum: 900,
  })
  expiresIn!: number;

  @ApiProperty({
    description: 'Authenticated user information.',
    type: () => UserResponseDoc,
  })
  user!: UserResponseDoc;
}
