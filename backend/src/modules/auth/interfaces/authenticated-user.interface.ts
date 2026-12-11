export interface AuthenticatedUser {
  readonly id: string;
  readonly roleId: string;
  readonly fullName: string;
  readonly email: string;
  readonly isActive: boolean;
}
