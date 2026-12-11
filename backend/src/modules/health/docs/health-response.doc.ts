import { ApiProperty } from '@nestjs/swagger';

export class DatabaseHealthDoc {
  @ApiProperty({
    description: 'Database connectivity status.',
    enum: ['up', 'down'],
    example: 'up',
  })
  status!: 'up' | 'down';
}

export class HealthResponseDoc {
  @ApiProperty({
    description: 'Overall application health.',
    enum: ['ok', 'error'],
    example: 'ok',
  })
  status!: 'ok' | 'error';

  @ApiProperty({
    description: 'Service identifier.',
    example: 'arroyo-alert-api',
  })
  service!: string;

  @ApiProperty({
    description: 'Health check timestamp.',
    format: 'date-time',
    example: '2026-12-11T12:00:00.000Z',
  })
  timestamp!: string;

  @ApiProperty({
    description: 'Application uptime in seconds.',
    example: 3600,
    minimum: 0,
    type: 'integer',
  })
  uptime!: number;

  @ApiProperty({
    description: 'Database health information.',
    type: () => DatabaseHealthDoc,
  })
  database!: DatabaseHealthDoc;
}
