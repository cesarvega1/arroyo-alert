import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ValidationIssueDoc {
  @ApiProperty({
    description: 'Path to the invalid field.',
    type: 'array',
    items: {
      oneOf: [{ type: 'string' }, { type: 'number' }],
    },
    example: ['email'],
  })
  path!: (string | number)[];

  @ApiProperty({
    description: 'Validation error message.',
    example: 'Invalid email address',
  })
  message!: string;
}

export class ValidationErrorDoc {
  @ApiProperty({
    description: 'HTTP status code.',
    example: 400,
  })
  statusCode!: number;

  @ApiProperty({
    description: 'List of validation issues.',
    type: () => [ValidationIssueDoc],
  })
  message!: ValidationIssueDoc[];

  @ApiPropertyOptional({
    description: 'HTTP error name.',
    example: 'Bad Request',
  })
  error?: string;
}
