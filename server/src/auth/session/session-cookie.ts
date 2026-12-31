import { SESSION_COOKIE_NAMES } from '@viewtube/shared';
import { FastifyInstance } from 'fastify';
import { IncomingHttpHeaders } from 'node:http';

const { secure: SECURE_COOKIE, insecure: INSECURE_COOKIE } = SESSION_COOKIE_NAMES;

const secureCookiePattern = new RegExp(`(^|;)[ \\t]*${SECURE_COOKIE}=`);
const insecureCookiePattern = new RegExp(`(^|;)[ \\t]*${INSECURE_COOKIE}=([^;]*)`, 'g');
const localHostPattern = /^(localhost|127\.[\d.]+|0\.0\.0\.0|\[::1\])(:\d+)?$/;

const isHttps = (headers: IncomingHttpHeaders): boolean =>
  secureCookiePattern.test(headers.cookie ?? '') ||
  /(^|,)\s*https\s*(,|$)/i.test(String(headers['x-forwarded-proto'])) ||
  headers.origin?.startsWith('https://') ||
  // Browsers only send this header over https and to localhost
  (Boolean(headers['sec-fetch-site']) && !localHostPattern.test(headers.host));

const toInsecureCookie = (cookie: string): string =>
  cookie.startsWith(`${SECURE_COOKIE}=`)
    ? cookie
        .replace(SECURE_COOKIE, INSECURE_COOKIE)
        .replace('; Secure', '')
        .replace('SameSite=None', 'SameSite=Lax')
    : cookie;

/**
 * `@nestjs/authentication` only knows the secure cookie. For browsers on plain http, which would
 * drop it, these hooks translate it from and to the insecure one.
 */
export const registerSessionCookieHooks = (fastify: FastifyInstance): void => {
  fastify.addHook('onRequest', async request => {
    const { headers } = request.raw;
    if (!headers.cookie) return;

    if (isHttps(headers)) {
      headers.cookie = headers.cookie.replace(insecureCookiePattern, '');
    } else {
      request.headers = {
        cookie: headers.cookie.replace(insecureCookiePattern, `$1${SECURE_COOKIE}=$2`)
      };
    }
  });

  fastify.addHook('onSend', async (request, reply) => {
    if (!reply.hasHeader('set-cookie') || isHttps(request.raw.headers)) return;

    const cookies = [reply.getHeader('set-cookie')].flat() as Array<string>;
    reply.removeHeader('set-cookie');
    reply.header('set-cookie', cookies.map(toInsecureCookie));
  });
};
