import { describe, it, expect } from 'vitest';

import { validate } from './env.validation.js';

describe('Refresh token environment validation', () => {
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

    REFRESH_TOKEN_EXPIRES_IN: '604800',
  };

  it('should accept a valid refresh token configuration', () => {
    const result = validate(validConfig);

    expect(result.REFRESH_TOKEN_EXPIRES_IN).toBe(604800);
  });

  it('should transform refresh token expiration into a number', () => {
    const result = validate(validConfig);

    expect(typeof result.REFRESH_TOKEN_EXPIRES_IN).toBe('number');
  });

  it('should use the default refresh token expiration', () => {
    const result = validate({
      ...validConfig,
      REFRESH_TOKEN_EXPIRES_IN: undefined,
    });

    expect(result.REFRESH_TOKEN_EXPIRES_IN).toBe(604800);
  });

  it.each(['86400', '172800', '259200', '604800'])(
    'should accept valid refresh token expiration: %s',
    (expiration) => {
      const result = validate({
        ...validConfig,
        REFRESH_TOKEN_EXPIRES_IN: expiration,
      });

      expect(result.REFRESH_TOKEN_EXPIRES_IN).toBe(Number(expiration));
    },
  );

  it.each(['0', '-1', '86399', '604801', '86400.5', '7d', 'invalid', '', ' '])(
    'should reject invalid refresh token expiration: %s',
    (expiration) => {
      expect(() =>
        validate({
          ...validConfig,
          REFRESH_TOKEN_EXPIRES_IN: expiration,
        }),
      ).toThrow(/REFRESH_TOKEN_EXPIRES_IN/);
    },
  );

  it('should keep access and refresh token expirations independent', () => {
    const result = validate({
      ...validConfig,
      JWT_ACCESS_EXPIRES_IN: '300',
      REFRESH_TOKEN_EXPIRES_IN: '86400',
    });

    expect(result.JWT_ACCESS_EXPIRES_IN).toBe(300);

    expect(result.REFRESH_TOKEN_EXPIRES_IN).toBe(86400);
  });
});
