import type { User } from '../entities/user.entity.js';

export interface UserResponseDto {
  id: string;
  roleId: string;
  fullName: string;
  email: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toUserResponse(user: User): UserResponseDto {
  return {
    id: user.id,
    roleId: user.roleId,
    fullName: user.fullName,
    email: user.email,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
