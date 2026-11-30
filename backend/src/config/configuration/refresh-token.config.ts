import { registerAs } from '@nestjs/config';
import { validate } from '../validators/env.validation.js';

export default registerAs('refreshToken', () => {
  const env = validate(process.env);

  return {
    expiresIn: env.REFRESH_TOKEN_EXPIRES_IN,
  };
});
