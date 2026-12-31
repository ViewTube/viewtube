import { AuthenticationModuleOptions } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { SESSION_COOKIE_NAMES } from '@viewtube/shared';
import {
  SESSION_ABSOLUTE_TTL,
  SESSION_IDLE_TTL,
  SESSION_TOUCH_INTERVAL
} from '../constants/session';

export const getAuthenticationOptions = (
  configService: ConfigService
): AuthenticationModuleOptions => {
  const clientOrigin = configService.get<string>('VIEWTUBE_CORS_ORIGIN');

  return {
    session: {
      absoluteTtl: SESSION_ABSOLUTE_TTL,
      idleTtl: SESSION_IDLE_TTL,
      touchInterval: SESSION_TOUCH_INTERVAL,
      // For browsers on plain http, session-cookie.ts translates this cookie
      cookieName: SESSION_COOKIE_NAMES.secure,
      // Only a client on another site needs `none`
      cookie: { secure: true, sameSite: clientOrigin ? 'none' : 'lax' },
      trustedOrigins: clientOrigin ? [clientOrigin] : []
    }
  };
};
