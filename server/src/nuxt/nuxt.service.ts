import type { SendOptions } from '@fastify/static';
import { Injectable } from '@nestjs/common';
import { LIMITS_HELP_URL, VISITOR_ADDRESS_HEADER } from '@viewtube/shared';
import { FastifyReply, FastifyRequest } from 'fastify';
import type { NodeHandler } from 'h3';
import { LimitReachedException } from 'server/limits/limit-reached.exception';
import { LimitsService } from 'server/limits/limits.service';
import { visitorOf } from 'server/limits/visitor';
import { resolveNuxtPath, resolveStaticFileList } from './nuxt.resolver';

const importerFunction = new Function('module', 'return import(module)');

const getCacheOptions = (pathname: string): SendOptions => {
  if (pathname === '/_nuxt/builds/latest.json') return { maxAge: 0 };
  if (pathname.startsWith('/_nuxt/')) return { maxAge: '365d', immutable: true };
  return { maxAge: '1d' };
};

const isLoopback = (ip: string): boolean => /^(::1$|(::ffff:)?127\.)/i.test(ip);

const limitReachedPage = (message: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <meta name="color-scheme" content="light dark" />
    <title>Too many pages - ViewTube</title>
  </head>
  <body>
    <h1>Too many pages</h1>
    <p>${message} <a href="${LIMITS_HELP_URL}">Learn more</a></p>
  </body>
</html>`;

@Injectable()
export class NuxtService {
  nuxtListener: NodeHandler = null;
  nuxtPath: string = null;
  staticFileList: Array<string> = [];

  constructor(private limitsService: LimitsService) {}

  async init() {
    this.nuxtListener = await this.importNuxtListener();
  }

  async importNuxtListener(): Promise<NodeHandler> {
    this.nuxtPath = resolveNuxtPath();
    this.staticFileList = await resolveStaticFileList(this.nuxtPath);
    const nuxt = await importerFunction(`file://${this.nuxtPath}/server/index.mjs`);
    if (!nuxt?.listener || typeof nuxt.listener !== 'function') {
      throw new Error(
        'No compiled client found. Make sure to run "pnpm run build" inside the client folder before starting the server.'
      );
    }
    return nuxt.listener;
  }

  async getPage(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const [pathname] = request.url.split('?');

    if (this.staticFileList.some(el => el.replaceAll('\\', '/') === pathname)) {
      reply.sendFile(pathname, getCacheOptions(pathname));
    } else if (typeof this.nuxtListener === 'function') {
      if (!(await this.countPage(request, reply))) return;

      // Always overwritten, so that visitors can't choose their address
      request.raw.headers[VISITOR_ADDRESS_HEADER] = request.ip;
      this.nuxtListener(request.raw, reply.raw);
    } else {
      reply.code(404).send({
        statusCode: 404,
        message: `Cannot ${request.method} ${request.url}`,
        error: 'Not Found'
      });
    }
  }

  private async countPage(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    // The health check of the container must always get a page
    if (isLoopback(request.ip)) return true;

    try {
      await this.limitsService.take('pages', visitorOf(request));
      return true;
    } catch (error) {
      if (!(error instanceof LimitReachedException)) throw error;

      reply
        .code(429)
        .header('retry-after', error.retryAfterSeconds)
        .header('cache-control', 'no-store')
        .type('text/html')
        .send(limitReachedPage(error.message));
      return false;
    }
  }
}
