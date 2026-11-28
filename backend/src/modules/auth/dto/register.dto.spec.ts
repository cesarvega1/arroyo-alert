import { describe, it, expect } from 'vitest';

import { registerSchema } from './register.dto.js';

describe('RegisterDto', () => {
  const validInput = {
    fullName: 'Test Citizen',
    email: 'citizen@example.com',
    password: 'SecurePassword2026',
  };

  it('should accept valid registration data', () => {
    const result = registerSchema.safeParse(validInput);

    expect(result.success).toBe(true);
  });

  it('should trim the full name', () => {
    const result = registerSchema.parse({
      ...validInput,
      fullName: '  Test Citizen  ',
    });

    expect(result.fullName).toBe('Test Citizen');
  });

  it('should normalize email addresses', () => {
    const result = registerSchema.parse({
      ...validInput,
      email: '  CITIZEN@EXAMPLE.COM  ',
    });

    expect(result.email).toBe('citizen@example.com');
  });

  it('should reject invalid email addresses', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      email: 'invalid-email',
    });

    expect(result.success).toBe(false);
  });

  it('should reject short full names', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      fullName: 'A',
    });

    expect(result.success).toBe(false);
  });

  it('should reject full names longer than 150 characters', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      fullName: 'A'.repeat(151),
    });

    expect(result.success).toBe(false);
  });

  it('should reject passwords shorter than 15 characters', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      password: 'A'.repeat(14),
    });

    expect(result.success).toBe(false);
  });

  it('should accept passwords with exactly 15 characters', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      password: 'A'.repeat(15),
    });

    expect(result.success).toBe(true);
  });

  it('should accept passwords with exactly 128 characters', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      password: 'A'.repeat(128),
    });

    expect(result.success).toBe(true);
  });

  it('should reject passwords longer than 128 characters', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      password: 'A'.repeat(129),
    });

    expect(result.success).toBe(false);
  });

  it('should preserve password whitespace', () => {
    const password = '  SecurePassword2026  ';

    const result = registerSchema.parse({
      ...validInput,
      password,
    });

    expect(result.password).toBe(password);
  });

  it('should reject missing required fields', () => {
    const result = registerSchema.safeParse({});

    expect(result.success).toBe(false);
  });

  it('should reject unauthorized role IDs', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      roleId: '550e8400-e29b-41d4-a716-446655440001',
    });

    expect(result.success).toBe(false);
  });

  it('should reject unauthorized role names', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      role: 'ADMIN',
    });

    expect(result.success).toBe(false);
  });

  it('should reject unauthorized account status fields', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      isActive: true,
    });

    expect(result.success).toBe(false);
  });

  it('should reject password hashes provided by clients', () => {
    const result = registerSchema.safeParse({
      ...validInput,
      passwordHash: 'client-provided-hash',
    });

    expect(result.success).toBe(false);
  });
});
