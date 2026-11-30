import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';

import cookieParser from 'cookie-parser';

import appConfig from './app.config.js';

export function setupApp(app: INestApplication): void {
  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);

  app.use(cookieParser());

  app.setGlobalPrefix(config.apiPrefix);
}
