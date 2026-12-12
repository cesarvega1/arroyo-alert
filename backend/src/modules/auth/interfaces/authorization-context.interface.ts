import type { RoleName } from '../../roles/enums/role-name.enum.js';

import type { PermissionName } from '../../permissions/enums/permission-name.enum.js';

export interface AuthorizationContext {
  readonly roleId: string;

  readonly roleName: RoleName;

  readonly permissions: readonly PermissionName[];
}
