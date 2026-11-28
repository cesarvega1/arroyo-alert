import { Entity, PrimaryColumn, ManyToOne, JoinColumn } from 'typeorm';

import type { Relation } from 'typeorm';

import { Role } from './role.entity.js';
import { Permission } from '../../permissions/entities/permission.entity.js';

@Entity('role_permissions')
export class RolePermission {
  @PrimaryColumn({
    name: 'role_id',
    type: 'uuid',
  })
  roleId: string;

  @PrimaryColumn({
    name: 'permission_id',
    type: 'uuid',
  })
  permissionId: string;

  @ManyToOne(() => Role, (role) => role.rolePermissions, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'role_id',
  })
  role: Relation<Role>;

  @ManyToOne(() => Permission, (permission) => permission.rolePermissions, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'permission_id',
  })
  permission: Relation<Permission>;
}
