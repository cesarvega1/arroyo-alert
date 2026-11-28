import { RoleName } from '../enums/role-name.enum.js';
import { PermissionName } from '../../permissions/enums/permission-name.enum.js';

export const ROLE_DESCRIPTIONS: Readonly<Record<RoleName, string>> = {
  [RoleName.ADMIN]:
    'Manages system administration, security and platform operations.',

  [RoleName.MODERATOR]:
    'Reviews citizen reports, moderates content and manages incidents.',

  [RoleName.CITIZEN]:
    'Creates citizen reports and accesses public platform information.',
};

export const PERMISSION_DESCRIPTIONS: Readonly<Record<PermissionName, string>> =
  {
    // Users
    [PermissionName.USERS_READ]: 'View registered users.',

    [PermissionName.USERS_UPDATE]: 'Update registered users.',

    [PermissionName.USERS_MANAGE_STATUS]:
      'Activate or deactivate user accounts.',

    [PermissionName.USERS_READ_OWN]: 'View own user profile.',

    [PermissionName.USERS_UPDATE_OWN]: 'Update own user profile.',

    // Roles
    [PermissionName.ROLES_READ]: 'View system roles.',

    [PermissionName.ROLES_ASSIGN]: 'Assign roles to users.',

    // Permissions
    [PermissionName.PERMISSIONS_READ]: 'View system permissions.',

    [PermissionName.PERMISSIONS_MANAGE]: 'Manage role permission assignments.',

    // Reports
    [PermissionName.REPORTS_CREATE]: 'Create citizen reports.',

    [PermissionName.REPORTS_READ]: 'View publicly available reports.',

    [PermissionName.REPORTS_READ_OWN]: 'View own citizen reports.',

    [PermissionName.REPORTS_UPDATE_OWN]: 'Update own eligible citizen reports.',

    [PermissionName.REPORTS_MODERATE]: 'Review and moderate citizen reports.',

    [PermissionName.REPORTS_VERIFY]: 'Verify citizen reports.',

    [PermissionName.REPORTS_REJECT]: 'Reject invalid citizen reports.',

    // Incidents
    [PermissionName.INCIDENTS_READ]: 'View publicly available incidents.',

    [PermissionName.INCIDENTS_CREATE]: 'Create validated incidents.',

    [PermissionName.INCIDENTS_UPDATE]: 'Update incident information.',

    [PermissionName.INCIDENTS_RESOLVE]: 'Resolve validated incidents.',

    // Alerts
    [PermissionName.ALERTS_READ]: 'View published community alerts.',

    [PermissionName.ALERTS_PUBLISH]: 'Publish community alerts.',

    [PermissionName.ALERTS_REVOKE]: 'Revoke published community alerts.',

    // Audit
    [PermissionName.AUDIT_READ]: 'View system audit logs.',
  };

export const ROLE_PERMISSIONS: Readonly<
  Record<RoleName, readonly PermissionName[]>
> = {
  [RoleName.ADMIN]: Object.values(PermissionName),

  [RoleName.MODERATOR]: [
    PermissionName.USERS_READ_OWN,
    PermissionName.USERS_UPDATE_OWN,

    PermissionName.REPORTS_CREATE,
    PermissionName.REPORTS_READ,
    PermissionName.REPORTS_READ_OWN,
    PermissionName.REPORTS_UPDATE_OWN,
    PermissionName.REPORTS_MODERATE,
    PermissionName.REPORTS_VERIFY,
    PermissionName.REPORTS_REJECT,

    PermissionName.INCIDENTS_READ,
    PermissionName.INCIDENTS_CREATE,
    PermissionName.INCIDENTS_UPDATE,
    PermissionName.INCIDENTS_RESOLVE,

    PermissionName.ALERTS_READ,
  ],

  [RoleName.CITIZEN]: [
    PermissionName.USERS_READ_OWN,
    PermissionName.USERS_UPDATE_OWN,

    PermissionName.REPORTS_CREATE,
    PermissionName.REPORTS_READ,
    PermissionName.REPORTS_READ_OWN,
    PermissionName.REPORTS_UPDATE_OWN,

    PermissionName.INCIDENTS_READ,

    PermissionName.ALERTS_READ,
  ],
};
