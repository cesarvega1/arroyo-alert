import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';

import type { ConfigType } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import jwtConfig from '../../../config/configuration/jwt.config.js';

import type {
  JwtPayload,
  VerifiedJwtPayload,
} from '../interfaces/jwt-payload.interface.js';

const verifiedJwtPayloadSchema = z
  .object({
    sub: z.uuid(),

    tokenType: z.literal('access'),

    jti: z.uuid(),

    iss: z.string().min(1),

    aud: z.string().min(1),

    iat: z.number().int().positive(),

    exp: z.number().int().positive(),
  })
  .refine(
    (payload) =>
      payload.exp > payload.iat &&
      payload.exp - payload.iat <= 900 &&
      payload.iat <= Math.floor(Date.now() / 1000),
    {
      message: 'Invalid token lifetime',
    },
  );

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,

    @Inject(jwtConfig.KEY)
    private readonly jwtConfiguration: ConfigType<typeof jwtConfig>,
  ) {}

  async generateAccessToken(userId: string): Promise<string> {
    const subject = z.uuid().parse(userId);

    const payload: JwtPayload = {
      sub: subject,
      tokenType: 'access',
      jti: randomUUID(),
    };

    return this.jwtService.signAsync(payload);
  }

  getAccessTokenExpiration(): number {
    return this.jwtConfiguration.accessExpiresIn;
  }

  async verifyAccessToken(token: string): Promise<VerifiedJwtPayload> {
    try {
      const payload =
        await this.jwtService.verifyAsync<Record<string, unknown>>(token);

      return verifiedJwtPayloadSchema.parse(payload);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
