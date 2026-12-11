import { ApiProperty } from '@nestjs/swagger';

import type { LoginDto } from '../dto/login.dto.js';

export class LoginRequestDoc implements LoginDto {
  @ApiProperty({
    description: 'Registered email address.',
    example: 'citizen@example.com',
    format: 'email',
    maxLength: 254,
  })
  email!: string;

  @ApiProperty({
    description: 'Account password.',
    format: 'password',
    minLength: 1,
    maxLength: 128,
    writeOnly: true,
  })
  password!: string;
}
