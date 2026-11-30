import type { RefreshTokenResult } from './refresh-token-result.interface.js';

export interface RefreshTokenRotation extends RefreshTokenResult {
  userId: string;
}

export type RefreshTokenRotationResult =
  | {
      success: true;
      session: RefreshTokenRotation;
    }
  | {
      success: false;
    };
