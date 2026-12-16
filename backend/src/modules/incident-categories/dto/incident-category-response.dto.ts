import { ApiProperty } from '@nestjs/swagger';

export class IncidentCategoryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'STRONG_CURRENT' })
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Fast-moving water that may sweep away people or vehicles.',
  })
  description!: string | null;
}
