import { SetMetadata } from '@nestjs/common';

import { ROLES_KEY } from '../constants/auth-metadata.constant.js';

import type { RoleName } from '../../roles/enums/role-name.enum.js';

export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES_KEY, roles);
