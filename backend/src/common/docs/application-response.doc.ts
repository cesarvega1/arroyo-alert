import { ApiProperty } from '@nestjs/swagger';

export class ApplicationResponseDoc {
  @ApiProperty({
    example: 'ARROYO ALERT API',
  })
  name!: string;

  @ApiProperty({
    example: '1.0.0',
  })
  version!: string;

  @ApiProperty({
    example: 'running',
    enum: ['running'],
  })
  status!: string;

  @ApiProperty({
    example: 'Citizen reporting and flood monitoring platform',
  })
  description!: string;
}
