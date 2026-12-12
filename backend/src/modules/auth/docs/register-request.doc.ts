import { ApiProperty } from '@nestjs/swagger';

import type { RegisterDto } from '../dto/register.dto.js';

export class RegisterRequestDoc implements RegisterDto {
  @ApiProperty({
    description: 'Full name of the citizen.',
    example: 'Example Citizen',
    minLength: 2,
    maxLength: 150,
  })
  fullName!: string;

  @ApiProperty({
    description: 'Unique email address.',
    example: 'citizen@example.com',
    format: 'email',
    maxLength: 254,
  })
  email!: string;

  @ApiProperty({
    description: 'Account password.',
    minLength: 15,
    maxLength: 128,
    format: 'password',
    writeOnly: true,
  })
  password!: string;
}
