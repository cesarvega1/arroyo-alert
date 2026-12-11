import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class HttpErrorDoc {
  @ApiProperty({
    description: 'HTTP status code.',
    example: 403,
  })
  statusCode!: number;

  @ApiProperty({
    description: 'Human-readable error message.',
    example: 'Access denied',
  })
  message!: string;

  @ApiPropertyOptional({
    description: 'HTTP error name.',
    example: 'Forbidden',
  })
  error?: string;
}
