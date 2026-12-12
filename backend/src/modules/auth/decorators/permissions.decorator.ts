import { SetMetadata } from '@nestjs/common';

import { PERMISSIONS_KEY } from '../constants/auth-metadata.constant.js';

import type { PermissionName } from '../../permissions/enums/permission-name.enum.js';

export const Permissions = (...permissions: PermissionName[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
