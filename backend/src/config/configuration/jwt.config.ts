import { registerAs } from '@nestjs/config';
import { validate } from '../validators/env.validation.js';

export default registerAs('jwt', () => {
  const env = validate(process.env);

  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  };
});
