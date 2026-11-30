import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

import { randomUUID, randomBytes } from 'node:crypto';

import { beforeEach, describe, expect, it } from 'vitest';

import { TokenService } from './token.service.js';

describe('TokenService', () => {
  let tokenService: TokenService;
  let jwtService: JwtService;

  const secret = randomBytes(64).toString('hex');

  const issuer = 'arroyo-alert-api';
  const audience = 'arroyo-alert-client';
  const expiresIn = 900;

  const userId = randomUUID();

  const createPayload = () => ({
    sub: userId,
    tokenType: 'access',
    jti: randomUUID(),
  });

  beforeEach(() => {
    jwtService = new JwtService({
      secret,

      signOptions: {
        algorithm: 'HS256',
        expiresIn,
        issuer,
        audience,
      },

      verifyOptions: {
        algorithms: ['HS256'],
        issuer,
        audience,
        ignoreExpiration: false,
      },
    });

    tokenService = new TokenService(jwtService, {
      accessSecret: secret,
      accessExpiresIn: expiresIn,
      issuer,
      audience,
    });
  });

  describe('Token generation', () => {
    it('should be defined', () => {
      expect(tokenService).toBeDefined();
    });

    it('should generate an access token', async () => {
      const token = await tokenService.generateAccessToken(userId);

      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3);
    });

    it('should include the user ID as subject', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const payload = await tokenService.verifyAccessToken(token);

      expect(payload.sub).toBe(userId);
    });

    it('should include the access token type', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const payload = await tokenService.verifyAccessToken(token);

      expect(payload.tokenType).toBe('access');
    });

    it('should include the configured issuer', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const payload = await tokenService.verifyAccessToken(token);

      expect(payload.iss).toBe(issuer);
    });

    it('should include the configured audience', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const payload = await tokenService.verifyAccessToken(token);

      expect(payload.aud).toBe(audience);
    });

    it('should expire after 900 seconds', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const payload = await tokenService.verifyAccessToken(token);

      expect(payload.exp - payload.iat).toBe(expiresIn);
    });

    it('should generate unique token identifiers', async () => {
      const firstToken = await tokenService.generateAccessToken(userId);

      const secondToken = await tokenService.generateAccessToken(userId);

      const firstPayload = await tokenService.verifyAccessToken(firstToken);

      const secondPayload = await tokenService.verifyAccessToken(secondToken);

      expect(firstPayload.jti).not.toBe(secondPayload.jti);
      expect(firstToken).not.toBe(secondToken);
    });

    it('should reject invalid user identifiers', async () => {
      await expect(
        tokenService.generateAccessToken('invalid-user-id'),
      ).rejects.toThrow();
    });

    it('should not include sensitive user information', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const payload = await jwtService.verifyAsync(token);

      expect(payload).not.toHaveProperty('password');
      expect(payload).not.toHaveProperty('passwordHash');
      expect(payload).not.toHaveProperty('email');
      expect(payload).not.toHaveProperty('secret');
    });

    it('should sign tokens with HS256', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const encodedHeader = token.split('.')[0];
      const header = JSON.parse(
        Buffer.from(encodedHeader, 'base64url').toString('utf8'),
      ) as { alg?: string };

      expect(header.alg).toBe('HS256');
    });
  });

  describe('Token verification', () => {
    it('should verify a valid access token', async () => {
      const token = await tokenService.generateAccessToken(userId);

      await expect(
        tokenService.verifyAccessToken(token),
      ).resolves.toMatchObject({
        sub: userId,
        tokenType: 'access',
        iss: issuer,
        aud: audience,
      });
    });

    it('should reject malformed tokens', async () => {
      await expect(
        tokenService.verifyAccessToken('invalid-token'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should reject empty tokens', async () => {
      await expect(tokenService.verifyAccessToken('')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject expired tokens', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        expiresIn: -1,
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens signed with another secret', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        secret: randomBytes(64).toString('hex'),
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens with an invalid issuer', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        issuer: 'another-api',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens with an invalid audience', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        audience: 'another-client',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject unsupported signing algorithms', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        algorithm: 'HS384',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject manipulated signatures', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const [header, payload, signature] = token.split('.');

      const modifiedSignature =
        (signature.charAt(0) === 'a' ? 'b' : 'a') + signature.slice(1);

      const manipulatedToken = `${header}.${payload}.${modifiedSignature}`;

      await expect(
        tokenService.verifyAccessToken(manipulatedToken),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should reject manipulated payloads', async () => {
      const token = await tokenService.generateAccessToken(userId);

      const [header, , signature] = token.split('.');

      const modifiedPayload = Buffer.from(
        JSON.stringify({
          sub: randomUUID(),
          tokenType: 'access',
        }),
      ).toString('base64url');

      const manipulatedToken = `${header}.${modifiedPayload}.${signature}`;

      await expect(
        tokenService.verifyAccessToken(manipulatedToken),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Claims validation', () => {
    it('should reject tokens without a subject', async () => {
      const token = await jwtService.signAsync({
        tokenType: 'access',
        jti: randomUUID(),
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens with an invalid subject', async () => {
      const token = await jwtService.signAsync({
        ...createPayload(),
        sub: 'invalid-uuid',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens without a token type', async () => {
      const token = await jwtService.signAsync({
        sub: userId,
        jti: randomUUID(),
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject refresh tokens as access tokens', async () => {
      const token = await jwtService.signAsync({
        ...createPayload(),
        tokenType: 'refresh',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens without a token identifier', async () => {
      const token = await jwtService.signAsync({
        sub: userId,
        tokenType: 'access',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject invalid token identifiers', async () => {
      const token = await jwtService.signAsync({
        ...createPayload(),
        jti: 'invalid-uuid',
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens without expiration', async () => {
      const signer = new JwtService({
        secret,

        signOptions: {
          algorithm: 'HS256',
          issuer,
          audience,
        },
      });

      const token = await signer.signAsync(createPayload());

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens without an issued-at claim', async () => {
      const signer = new JwtService({
        secret,

        signOptions: {
          algorithm: 'HS256',
          issuer,
          audience,
          noTimestamp: true,
        },
      });

      const token = await signer.signAsync({
        ...createPayload(),
        exp: Math.floor(Date.now() / 1000) + 900,
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject excessively long token lifetimes', async () => {
      const token = await jwtService.signAsync(createPayload(), {
        expiresIn: 3600,
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject tokens issued in the future', async () => {
      const token = await jwtService.signAsync({
        ...createPayload(),
        iat: Math.floor(Date.now() / 1000) + 3600,
      });

      await expect(tokenService.verifyAccessToken(token)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });
});
