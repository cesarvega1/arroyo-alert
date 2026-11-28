import { describe, it, expect } from 'vitest';

import { createUserSchema } from './create-user.dto.js';
import { updateUserSchema } from './update-user.dto.js';
import { toUserResponse } from './user-response.dto.js';

import { User } from '../entities/user.entity.js';
import { normalizeEmail } from '../utils/normalize-email.util.js';

describe('User DTOs', () => {
  const roleId = '550e8400-e29b-41d4-a716-446655440001';

  const validInput = {
    fullName: 'Test User',
    email: 'test@example.com',
    passwordHash: 'test-only-password-hash',
    roleId,
  };

  describe('CreateUserDto', () => {
    it('should accept valid user data', () => {
      const result = createUserSchema.safeParse(validInput);

      expect(result.success).toBe(true);
    });

    it('should normalize email addresses', () => {
      const result = createUserSchema.parse({
        ...validInput,
        email: '  TEST@EXAMPLE.COM  ',
      });

      expect(result.email).toBe('test@example.com');
    });

    it('should trim full names', () => {
      const result = createUserSchema.parse({
        ...validInput,
        fullName: '  Test User  ',
      });

      expect(result.fullName).toBe('Test User');
    });

    it('should reject invalid email addresses', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        email: 'invalid-email',
      });

      expect(result.success).toBe(false);
    });

    it('should reject short full names', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        fullName: 'A',
      });

      expect(result.success).toBe(false);
    });

    it('should reject names longer than 150 characters', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        fullName: 'A'.repeat(151),
      });

      expect(result.success).toBe(false);
    });

    it('should reject empty password hashes', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        passwordHash: '',
      });

      expect(result.success).toBe(false);
    });

    it('should reject password hashes longer than 255 characters', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        passwordHash: 'A'.repeat(256),
      });

      expect(result.success).toBe(false);
    });

    it('should reject invalid role UUIDs', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        roleId: 'invalid-role',
      });

      expect(result.success).toBe(false);
    });

    it('should reject unauthorized properties', () => {
      const result = createUserSchema.safeParse({
        ...validInput,
        isActive: false,
      });

      expect(result.success).toBe(false);
    });
  });

  describe('UpdateUserDto', () => {
    it('should accept a full name update', () => {
      const result = updateUserSchema.safeParse({
        fullName: 'Updated User',
      });

      expect(result.success).toBe(true);
    });

    it('should normalize updated email addresses', () => {
      const result = updateUserSchema.parse({
        email: '  NEW@EXAMPLE.COM  ',
      });

      expect(result.email).toBe('new@example.com');
    });

    it('should accept multiple valid fields', () => {
      const result = updateUserSchema.safeParse({
        fullName: 'Updated User',
        email: 'updated@example.com',
      });

      expect(result.success).toBe(true);
    });

    it('should reject empty updates', () => {
      const result = updateUserSchema.safeParse({});

      expect(result.success).toBe(false);
    });

    it('should reject invalid email addresses', () => {
      const result = updateUserSchema.safeParse({
        email: 'invalid-email',
      });

      expect(result.success).toBe(false);
    });

    it('should reject role modifications', () => {
      const result = updateUserSchema.safeParse({
        roleId,
      });

      expect(result.success).toBe(false);
    });

    it('should reject password hash modifications', () => {
      const result = updateUserSchema.safeParse({
        passwordHash: 'new-hash',
      });

      expect(result.success).toBe(false);
    });

    it('should reject account status modifications', () => {
      const result = updateUserSchema.safeParse({
        isActive: false,
      });

      expect(result.success).toBe(false);
    });
  });

  describe('UserResponseDto', () => {
    it('should return only authorized user properties', () => {
      const user = Object.assign(new User(), {
        id: '550e8400-e29b-41d4-a716-446655440000',
        roleId,
        fullName: 'Test User',
        email: 'test@example.com',
        passwordHash: 'test-only-hash',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        refreshTokens: [],
      });

      const result = toUserResponse(user);

      expect(Object.keys(result).sort()).toEqual(
        [
          'id',
          'roleId',
          'fullName',
          'email',
          'isActive',
          'createdAt',
          'updatedAt',
        ].sort(),
      );

      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('refreshTokens');
    });
  });

  describe('normalizeEmail', () => {
    it('should convert email addresses to lowercase', () => {
      expect(normalizeEmail('TEST@EXAMPLE.COM')).toBe('test@example.com');
    });

    it('should remove surrounding whitespace', () => {
      expect(normalizeEmail('  test@example.com  ')).toBe('test@example.com');
    });

    it('should preserve already normalized emails', () => {
      expect(normalizeEmail('test@example.com')).toBe('test@example.com');
    });
  });
});
