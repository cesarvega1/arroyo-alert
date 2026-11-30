import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';

import type { ConfigType } from '@nestjs/config';

import { InjectRepository } from '@nestjs/typeorm';

import { DataSource, IsNull } from 'typeorm';

import type { Repository, EntityManager } from 'typeorm';

import { randomBytes, randomUUID, createHash } from 'node:crypto';

import { z } from 'zod';

import refreshTokenConfig from '../../../config/configuration/refresh-token.config.js';

import { RefreshToken } from '../entities/refresh-token.entity.js';

import { User } from '../../users/entities/user.entity.js';

import type { RefreshTokenResult } from '../interfaces/refresh-token-result.interface.js';

import type {
  RefreshTokenRotation,
  RefreshTokenRotationResult,
} from '../interfaces/refresh-token-rotation.interface.js';

@Injectable()
export class RefreshTokenService {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,

    @Inject(refreshTokenConfig.KEY)
    private readonly configuration: ConfigType<typeof refreshTokenConfig>,

    private readonly dataSource: DataSource,
  ) {}

  generateToken(): string {
    return randomBytes(64).toString('hex');
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  getExpirationDate(): Date {
    return new Date(Date.now() + this.configuration.expiresIn * 1000);
  }

  async createSession(userId: string): Promise<RefreshTokenResult> {
    const validatedUserId = z.uuid().parse(userId);

    const refreshToken = this.generateToken();

    const tokenHash = this.hashToken(refreshToken);

    const familyId = randomUUID();

    const expiresAt = this.getExpirationDate();

    const entity = this.refreshTokenRepository.create({
      userId: validatedUserId,
      familyId,
      tokenHash,
      expiresAt,
      revokedAt: null,
      replacedById: null,
    });

    await this.refreshTokenRepository.save(entity);

    return {
      refreshToken,
      expiresAt,
      familyId,
    };
  }

  async rotateToken(rawToken: string): Promise<RefreshTokenRotation> {
    this.validateTokenFormat(rawToken);

    const tokenHash = this.hashToken(rawToken);

    const result =
      await this.dataSource.transaction<RefreshTokenRotationResult>(
        async (manager) => {
          const repository = manager.getRepository(RefreshToken);

          const initialToken = await repository.findOneBy({ tokenHash });

          if (!initialToken) {
            return { success: false };
          }

          const user = await this.lockUser(manager, initialToken.userId);

          if (!user) {
            return { success: false };
          }

          const currentToken = await repository.findOneBy({
            id: initialToken.id,
          });

          if (!currentToken) {
            return { success: false };
          }

          if (currentToken.revokedAt || !user.isActive) {
            await this.revokeFamily(
              manager,
              currentToken.familyId,
              currentToken.userId,
            );

            return { success: false };
          }

          if (currentToken.expiresAt.getTime() <= Date.now()) {
            await this.revokeFamily(
              manager,
              currentToken.familyId,
              currentToken.userId,
            );

            return { success: false };
          }

          const refreshToken = this.generateToken();

          const replacementHash = this.hashToken(refreshToken);

          await repository.update(currentToken.id, {
            revokedAt: new Date(),
          });

          const replacement = await repository.save(
            repository.create({
              userId: currentToken.userId,
              familyId: currentToken.familyId,
              tokenHash: replacementHash,
              expiresAt: currentToken.expiresAt,
              revokedAt: null,
              replacedById: null,
            }),
          );

          await repository.update(currentToken.id, {
            replacedById: replacement.id,
          });

          return {
            success: true,
            session: {
              refreshToken,
              userId: currentToken.userId,
              familyId: currentToken.familyId,
              expiresAt: currentToken.expiresAt,
            },
          };
        },
      );

    if (!result.success) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return result.session;
  }

  async revokeSession(rawToken: string): Promise<void> {
    this.validateTokenFormat(rawToken);

    const tokenHash = this.hashToken(rawToken);

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RefreshToken);

      const token = await repository.findOneBy({
        tokenHash,
      });

      if (!token) {
        return;
      }

      const user = await this.lockUser(manager, token.userId);

      if (!user) {
        return;
      }

      await this.revokeFamily(manager, token.familyId, token.userId);
    });
  }

  private async revokeFamily(
    manager: EntityManager,
    familyId: string,
    userId: string,
  ): Promise<void> {
    await manager.getRepository(RefreshToken).update(
      {
        familyId,
        userId,
        revokedAt: IsNull(),
      },
      {
        revokedAt: new Date(),
      },
    );
  }

  private async lockUser(
    manager: EntityManager,
    userId: string,
  ): Promise<User | null> {
    return manager.getRepository(User).findOne({
      where: { id: userId },
      lock: {
        mode: 'pessimistic_write',
      },
    });
  }

  private validateTokenFormat(token: string): void {
    if (typeof token !== 'string' || !/^[a-f0-9]{128}$/.test(token)) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }
}
