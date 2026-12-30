import { AuthenticationModuleOptions } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { isHttps, SESSION_COOKIE_NAMES } from '@viewtube/shared';
import {
  SESSION_ABSOLUTE_TTL,
  SESSION_IDLE_TTL,
  SESSION_TOUCH_INTERVAL
} from '../constants/session';

export const getAuthenticationOptions = (
  configService: ConfigService
): AuthenticationModuleOptions => {
  const secure = configService.get('NODE_ENV') === 'production' && isHttps();
  const clientOrigin = configService.get<string>('VIEWTUBE_CORS_ORIGIN');

  return {
    session: {
      absoluteTtl: SESSION_ABSOLUTE_TTL,
      idleTtl: SESSION_IDLE_TTL,
      touchInterval: SESSION_TOUCH_INTERVAL,
      cookieName: secure ? SESSION_COOKIE_NAMES.secure : SESSION_COOKIE_NAMES.insecure,
      // Only a client on another site needs `none`, and browsers only accept that over https
      cookie: { secure, sameSite: secure && clientOrigin ? 'none' : 'lax' },
      trustedOrigins: clientOrigin ? [clientOrigin] : []
    }
  };
};
