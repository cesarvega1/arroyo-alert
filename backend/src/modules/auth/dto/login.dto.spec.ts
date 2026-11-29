import { describe, it, expect } from 'vitest';

import { loginSchema } from './login.dto.js';

describe('LoginDto', () => {
  const validInput = {
    email: 'citizen@example.com',
    password: 'SecurePassword2026',
  };

  it('should accept valid login credentials', () => {
    const result = loginSchema.safeParse(validInput);

    expect(result.success).toBe(true);
  });

  it('should normalize email addresses', () => {
    const result = loginSchema.parse({
      ...validInput,
      email: '  CITIZEN@EXAMPLE.COM  ',
    });

    expect(result.email).toBe('citizen@example.com');
  });

  it('should reject invalid email addresses', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      email: 'invalid-email',
    });

    expect(result.success).toBe(false);
  });

  it('should reject empty email addresses', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      email: '',
    });

    expect(result.success).toBe(false);
  });

  it('should reject empty passwords', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      password: '',
    });

    expect(result.success).toBe(false);
  });

  it('should accept passwords shorter than 15 characters', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      password: '123456',
    });

    expect(result.success).toBe(true);
  });

  it('should accept passwords with exactly 128 characters', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      password: 'A'.repeat(128),
    });

    expect(result.success).toBe(true);
  });

  it('should reject passwords longer than 128 characters', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      password: 'A'.repeat(129),
    });

    expect(result.success).toBe(false);
  });

  it('should preserve password whitespace', () => {
    const password = '  SecurePassword2026  ';

    const result = loginSchema.parse({
      ...validInput,
      password,
    });

    expect(result.password).toBe(password);
  });

  it('should preserve password case sensitivity', () => {
    const result = loginSchema.parse(validInput);

    expect(result.password).toBe(validInput.password);
  });

  it('should reject missing email addresses', () => {
    const result = loginSchema.safeParse({
      password: validInput.password,
    });

    expect(result.success).toBe(false);
  });

  it('should reject missing passwords', () => {
    const result = loginSchema.safeParse({
      email: validInput.email,
    });

    expect(result.success).toBe(false);
  });

  it('should reject unauthorized role names', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      role: 'ADMIN',
    });

    expect(result.success).toBe(false);
  });

  it('should reject unauthorized role IDs', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      roleId: '550e8400-e29b-41d4-a716-446655440001',
    });

    expect(result.success).toBe(false);
  });

  it('should reject client-provided password hashes', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      passwordHash: 'client-provided-hash',
    });

    expect(result.success).toBe(false);
  });

  it('should reject unauthorized account status fields', () => {
    const result = loginSchema.safeParse({
      ...validInput,
      isActive: true,
    });

    expect(result.success).toBe(false);
  });

  it('should reject non-string credentials', () => {
    const result = loginSchema.safeParse({
      email: 123456,
      password: 123456,
    });

    expect(result.success).toBe(false);
  });
});
