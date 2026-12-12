import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';

import { PasswordService } from './password.service.js';

describe('PasswordService - Dummy Hash', () => {
  let service: PasswordService;

  const password = 'SecurePassword2026';

  beforeEach(() => {
    service = new PasswordService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should complete dummy password verification', async () => {
    await expect(service.verifyDummy(password)).resolves.toBeUndefined();
  });

  it('should generate a dummy hash on the first request', async () => {
    const hashSpy = vi.spyOn(service, 'hash');

    await service.verifyDummy(password);

    expect(hashSpy).toHaveBeenCalledTimes(1);
  });

  it('should generate the dummy hash from a random secret', async () => {
    const hashSpy = vi.spyOn(service, 'hash');

    await service.verifyDummy(password);

    expect(hashSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^[a-f0-9]{64}$/),
    );

    expect(hashSpy).not.toHaveBeenCalledWith(password);
  });

  it('should reuse the same dummy hash', async () => {
    const hashSpy = vi.spyOn(service, 'hash');

    await service.verifyDummy(password);

    await service.verifyDummy('AnotherPassword2026');

    await service.verifyDummy('ThirdPassword2026');

    expect(hashSpy).toHaveBeenCalledTimes(1);
  });

  it('should perform real password verification', async () => {
    const verifySpy = vi.spyOn(service, 'verify');

    await service.verifyDummy(password);

    expect(verifySpy).toHaveBeenCalledWith(
      password,
      expect.stringMatching(/^\$argon2id\$/),
    );

    expect(verifySpy).toHaveBeenCalledTimes(1);
  });

  it('should verify every supplied password', async () => {
    const verifySpy = vi.spyOn(service, 'verify');

    await service.verifyDummy(password);

    await service.verifyDummy('AnotherPassword2026');

    expect(verifySpy).toHaveBeenCalledTimes(2);
  });

  it('should generate only one hash during concurrent requests', async () => {
    const hashSpy = vi.spyOn(service, 'hash');

    await Promise.all([
      service.verifyDummy('PasswordOne2026'),
      service.verifyDummy('PasswordTwo2026'),
      service.verifyDummy('PasswordThree2026'),
    ]);

    expect(hashSpy).toHaveBeenCalledTimes(1);
  });

  it('should generate independent dummy hashes for different instances', async () => {
    const secondService = new PasswordService();

    const firstVerifySpy = vi.spyOn(service, 'verify');

    const secondVerifySpy = vi.spyOn(secondService, 'verify');

    await service.verifyDummy(password);

    await secondService.verifyDummy(password);

    const firstHash = firstVerifySpy.mock.calls[0]?.[1];

    const secondHash = secondVerifySpy.mock.calls[0]?.[1];

    expect(firstHash).toMatch(/^\$argon2id\$/);

    expect(secondHash).toMatch(/^\$argon2id\$/);

    expect(firstHash).not.toBe(secondHash);
  });

  it('should propagate unexpected hashing errors', async () => {
    const error = new Error('Hash generation failed');

    vi.spyOn(service, 'hash').mockRejectedValue(error);

    await expect(service.verifyDummy(password)).rejects.toBe(error);
  });

  it('should propagate unexpected verification errors', async () => {
    const error = new Error('Verification failed');

    vi.spyOn(service, 'verify').mockRejectedValue(error);

    await expect(service.verifyDummy(password)).rejects.toBe(error);
  });
});
