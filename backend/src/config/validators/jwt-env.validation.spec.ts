import { describe, it, expect } from 'vitest';

import { validate } from './env.validation.js';

describe('JWT environment validation', () => {
  const validConfig = {
    NODE_ENV: 'development',
    PORT: '3000',
    API_PREFIX: 'api/v1',

    DB_HOST: '127.0.0.1',
    DB_PORT: '5434',
    DB_USER: 'arroyo',
    DB_PASSWORD: 'mock_password',
    DB_NAME: 'arroyo_alert',

    JWT_ACCESS_SECRET: 'a'.repeat(128),
    JWT_ACCESS_EXPIRES_IN: '900',
    JWT_ISSUER: 'arroyo-alert-api',
    JWT_AUDIENCE: 'arroyo-alert-client',
  };

  it('should accept a valid JWT configuration', () => {
    const result = validate(validConfig);

    expect(result.JWT_ACCESS_SECRET).toBe(validConfig.JWT_ACCESS_SECRET);

    expect(result.JWT_ACCESS_EXPIRES_IN).toBe(900);

    expect(result.JWT_ISSUER).toBe('arroyo-alert-api');

    expect(result.JWT_AUDIENCE).toBe('arroyo-alert-client');
  });

  it('should reject missing JWT secrets', () => {
    expect(() =>
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: undefined,
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('should reject empty JWT secrets', () => {
    expect(() =>
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: '',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('should reject JWT secrets shorter than 128 characters', () => {
    expect(() =>
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: 'a'.repeat(127),
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('should reject JWT secrets longer than 128 characters', () => {
    expect(() =>
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: 'a'.repeat(129),
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('should reject non-hexadecimal JWT secrets', () => {
    expect(() =>
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: 'z'.repeat(128),
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('should reject placeholder JWT secrets', () => {
    expect(() =>
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: 'replace_with_a_secure_random_secret',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('should accept uppercase hexadecimal secrets', () => {
    const result = validate({
      ...validConfig,
      JWT_ACCESS_SECRET: 'AB'.repeat(64),
    });

    expect(result.JWT_ACCESS_SECRET).toBe('AB'.repeat(64));
  });

  it('should transform JWT expiration into a number', () => {
    const result = validate(validConfig);

    expect(typeof result.JWT_ACCESS_EXPIRES_IN).toBe('number');

    expect(result.JWT_ACCESS_EXPIRES_IN).toBe(900);
  });

  it('should use the default JWT expiration', () => {
    const result = validate({
      ...validConfig,
      JWT_ACCESS_EXPIRES_IN: undefined,
    });

    expect(result.JWT_ACCESS_EXPIRES_IN).toBe(900);
  });

  it.each(['60', '300', '600', '900'])(
    'should accept valid JWT expiration: %s',
    (expiration) => {
      const result = validate({
        ...validConfig,
        JWT_ACCESS_EXPIRES_IN: expiration,
      });

      expect(result.JWT_ACCESS_EXPIRES_IN).toBe(Number(expiration));
    },
  );

  it.each(['0', '-1', '59', '901', '900.5', '15m', 'invalid', ''])(
    'should reject invalid JWT expiration: %s',
    (expiration) => {
      expect(() =>
        validate({
          ...validConfig,
          JWT_ACCESS_EXPIRES_IN: expiration,
        }),
      ).toThrow(/JWT_ACCESS_EXPIRES_IN/);
    },
  );

  it.each(['JWT_ISSUER', 'JWT_AUDIENCE'])(
    'should reject missing JWT variable: %s',
    (key) => {
      expect(() =>
        validate({
          ...validConfig,
          [key]: undefined,
        }),
      ).toThrow(new RegExp(key));
    },
  );

  it.each(['JWT_ISSUER', 'JWT_AUDIENCE'])(
    'should reject empty JWT variable: %s',
    (key) => {
      expect(() =>
        validate({
          ...validConfig,
          [key]: '',
        }),
      ).toThrow(new RegExp(key));
    },
  );

  it.each(['JWT_ISSUER', 'JWT_AUDIENCE'])(
    'should reject whitespace-only JWT variable: %s',
    (key) => {
      expect(() =>
        validate({
          ...validConfig,
          [key]: '   ',
        }),
      ).toThrow(new RegExp(key));
    },
  );

  it('should normalize JWT issuer and audience', () => {
    const result = validate({
      ...validConfig,
      JWT_ISSUER: '  arroyo-alert-api  ',
      JWT_AUDIENCE: '  arroyo-alert-client  ',
    });

    expect(result.JWT_ISSUER).toBe('arroyo-alert-api');

    expect(result.JWT_AUDIENCE).toBe('arroyo-alert-client');
  });

  it('should not expose the JWT secret in validation errors', () => {
    const invalidSecret = 'sensitive-invalid-secret';

    expect.assertions(2);

    try {
      validate({
        ...validConfig,
        JWT_ACCESS_SECRET: invalidSecret,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(Error);

      expect(String(error)).not.toContain(invalidSecret);
    }
  });
});
