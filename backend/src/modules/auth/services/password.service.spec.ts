import { describe, beforeEach, it, expect } from 'vitest';

import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  let service: PasswordService;

  const password = 'SecurePassword2026';

  beforeEach(() => {
    service = new PasswordService();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should generate a password hash', async () => {
    const hash = await service.hash(password);

    expect(typeof hash).toBe('string');
    expect(hash.length).toBeGreaterThan(0);
  });

  it('should not return the original password', async () => {
    const hash = await service.hash(password);

    expect(hash).not.toBe(password);
  });

  it('should use the Argon2id algorithm', async () => {
    const hash = await service.hash(password);

    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('should use the configured Argon2id parameters', async () => {
    const hash = await service.hash(password);

    expect(hash).toContain('m=19456,t=2,p=1');
  });

  it('should generate different hashes for the same password', async () => {
    const firstHash = await service.hash(password);
    const secondHash = await service.hash(password);

    expect(firstHash).not.toBe(secondHash);
  });

  it('should verify a correct password', async () => {
    const hash = await service.hash(password);

    const result = await service.verify(password, hash);

    expect(result).toBe(true);
  });

  it('should reject an incorrect password', async () => {
    const hash = await service.hash(password);

    const result = await service.verify('IncorrectPassword2026', hash);

    expect(result).toBe(false);
  });

  it('should treat passwords as case-sensitive', async () => {
    const hash = await service.hash(password);

    const result = await service.verify(password.toLowerCase(), hash);

    expect(result).toBe(false);
  });

  it('should preserve password whitespace', async () => {
    const passwordWithSpaces = '  SecurePassword2026  ';

    const hash = await service.hash(passwordWithSpaces);

    expect(await service.verify(passwordWithSpaces, hash)).toBe(true);

    expect(await service.verify(passwordWithSpaces.trim(), hash)).toBe(false);
  });

  it('should verify different hashes of the same password', async () => {
    const firstHash = await service.hash(password);
    const secondHash = await service.hash(password);

    expect(await service.verify(password, firstHash)).toBe(true);

    expect(await service.verify(password, secondHash)).toBe(true);
  });

  it('should support passwords containing Unicode characters', async () => {
    const unicodePassword = 'ContraseñaSegura2026🔐';

    const hash = await service.hash(unicodePassword);

    expect(await service.verify(unicodePassword, hash)).toBe(true);
  });
});
