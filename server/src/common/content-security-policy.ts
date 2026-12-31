import type { FastifyHelmetOptions } from '@fastify/helmet';
import { CSP_NONCE_HEADER } from '@viewtube/shared';
import { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { IncomingMessage } from 'node:http';

const swaggerPages = ['/api', '/api/', '/api/index.html'];

const nonce = ({ headers }: IncomingMessage) => `'nonce-${headers[CSP_NONCE_HEADER]}'`;

export const contentSecurityPolicy: FastifyHelmetOptions['contentSecurityPolicy'] = {
  useDefaults: false,
  directives: {
    // Only left for prefetching, which Firefox checks against this
    defaultSrc: [`'self'`],
    objectSrc: [`'none'`],
    scriptSrc: [nonce, `'strict-dynamic'`],
    styleSrc: [`'self'`, nonce],
    // Server-rendered pages carry bound styles as attributes, which can't have a nonce
    styleSrcAttr: [`'unsafe-inline'`],
    imgSrc: [`'self'`, 'data:'],
    fontSrc: [`'self'`],
    connectSrc: [`'self'`],
    mediaSrc: [`'self'`, 'blob:'],
    workerSrc: [`'self'`],
    manifestSrc: [`'self'`],
    frameSrc: [`'self'`],
    formAction: [`'self'`],
    baseUri: [`'none'`],
    frameAncestors: [
      ({ url }: IncomingMessage) => (url.startsWith('/embed/') ? `'self'` : `'none'`)
    ]
  }
};

/** Has to run before Helmet, which reads the nonce. */
export const registerCspNonce = (fastify: FastifyInstance): void => {
  fastify.addHook('onRequest', async request => {
    request.raw.headers[CSP_NONCE_HEADER] = randomUUID();
  });

  // Swagger UI has no option for a nonce
  fastify.addHook('onSend', async (request, _reply, payload) => {
    if (typeof payload !== 'string' || !swaggerPages.includes(request.routeOptions.url)) {
      return payload;
    }
    const value = request.raw.headers[CSP_NONCE_HEADER];
    return payload.replace(/<(script|style)(?=[\s>])/g, `<$1 nonce="${value}"`);
  });
};
