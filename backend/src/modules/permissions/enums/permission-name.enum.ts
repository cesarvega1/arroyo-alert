export enum PermissionName {
  // Users
  USERS_READ = 'users.read',
  USERS_UPDATE = 'users.update',
  USERS_MANAGE_STATUS = 'users.manage_status',
  USERS_READ_OWN = 'users.read_own',
  USERS_UPDATE_OWN = 'users.update_own',

  // Roles
  ROLES_READ = 'roles.read',
  ROLES_ASSIGN = 'roles.assign',

  // Permissions
  PERMISSIONS_READ = 'permissions.read',
  PERMISSIONS_MANAGE = 'permissions.manage',

  // Reports
  REPORTS_CREATE = 'reports.create',
  REPORTS_READ = 'reports.read',
  REPORTS_READ_OWN = 'reports.read_own',
  REPORTS_UPDATE_OWN = 'reports.update_own',
  REPORTS_MODERATE = 'reports.moderate',
  REPORTS_VERIFY = 'reports.verify',
  REPORTS_REJECT = 'reports.reject',

  // Incidents
  INCIDENTS_READ = 'incidents.read',
  INCIDENTS_CREATE = 'incidents.create',
  INCIDENTS_UPDATE = 'incidents.update',
  INCIDENTS_RESOLVE = 'incidents.resolve',

  // Alerts
  ALERTS_READ = 'alerts.read',
  ALERTS_PUBLISH = 'alerts.publish',
  ALERTS_REVOKE = 'alerts.revoke',

  // Audit
  AUDIT_READ = 'audit.read',
}
