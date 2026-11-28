import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';

import type { Relation } from 'typeorm';

import { RolePermission } from './role-permission.entity.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'varchar',
    length: 50,
    unique: true,
  })
  name: string;

  @Column({
    type: 'text',
    nullable: true,
  })
  description: string | null;

  @OneToMany(() => RolePermission, (rolePermission) => rolePermission.role)
  rolePermissions: Relation<RolePermission[]>;

  @OneToMany(() => User, (user) => user.role)
  users: Relation<User[]>;
}
