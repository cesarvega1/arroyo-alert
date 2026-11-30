import type { LoginResponseDto } from '../dto/login-response.dto.js';

import type { RefreshTokenResult } from './refresh-token-result.interface.js';

export interface AuthenticationResult {
  response: LoginResponseDto;
  session: RefreshTokenResult;
}
