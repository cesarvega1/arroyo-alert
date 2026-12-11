import type { Request } from 'express';

import type { AuthenticatedUser } from './authenticated-user.interface.js';

import type { AuthorizationContext } from './authorization-context.interface.js';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;

  authorization?: AuthorizationContext;
}
