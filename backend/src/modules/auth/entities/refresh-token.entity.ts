import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

import type { Relation } from 'typeorm';

import { User } from '../../users/entities/user.entity.js';

@Entity('refresh_tokens')
@Index('UQ_refresh_tokens_token_hash', ['tokenHash'], {
  unique: true,
})
@Index('IDX_refresh_tokens_family_id', ['familyId'])
@Index('UQ_refresh_tokens_active_family', ['familyId'], {
  unique: true,
  where: '"revoked_at" IS NULL',
})
export class RefreshToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({
    name: 'user_id',
    type: 'uuid',
  })
  userId: string;

  @Column({
    name: 'family_id',
    type: 'uuid',
  })
  familyId: string;

  @Column({
    name: 'token_hash',
    type: 'varchar',
    length: 255,
    select: false,
  })
  tokenHash: string;

  @Column({
    name: 'expires_at',
    type: 'timestamptz',
  })
  expiresAt: Date;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
    nullable: true,
  })
  revokedAt: Date | null;

  @Column({
    name: 'replaced_by_id',
    type: 'uuid',
    nullable: true,
  })
  replacedById: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
  })
  createdAt: Date;

  @ManyToOne(() => User, (user) => user.refreshTokens, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @ManyToOne(() => RefreshToken, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'replaced_by_id' })
  replacedBy: Relation<RefreshToken> | null;
}
