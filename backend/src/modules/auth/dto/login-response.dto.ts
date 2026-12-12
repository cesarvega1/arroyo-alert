import type { UserResponseDto } from '../../users/dto/user-response.dto.js';

export interface LoginResponseDto {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: UserResponseDto;
}
