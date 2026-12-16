import { Throttle } from '@nestjs/throttler';

import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface.js';

export function ReportThrottle(limit: number) {
  return Throttle({
    default: {
      limit,
      ttl: 60_000,
      getTracker: (request) => {
        const { user, ip } = request as AuthenticatedRequest;
        return Promise.resolve(user?.id ?? ip ?? 'unknown');
      },
    },
  });
}
