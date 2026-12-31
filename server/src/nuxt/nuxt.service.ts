import type { SendOptions } from '@fastify/static';
import { Injectable } from '@nestjs/common';
import { VISITOR_ADDRESS_HEADER } from '@viewtube/shared';
import { FastifyReply, FastifyRequest } from 'fastify';
import type { NodeHandler } from 'h3';
import { resolveNuxtPath, resolveStaticFileList } from './nuxt.resolver';

const importerFunction = new Function('module', 'return import(module)');

const getCacheOptions = (pathname: string): SendOptions => {
  if (pathname === '/_nuxt/builds/latest.json') return { maxAge: 0 };
  if (pathname.startsWith('/_nuxt/')) return { maxAge: '365d', immutable: true };
  return { maxAge: '1d' };
};

@Injectable()
export class NuxtService {
  nuxtListener: NodeHandler = null;
  nuxtPath: string = null;
  staticFileList: Array<string> = [];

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

  getPage(request: FastifyRequest, reply: FastifyReply): void {
    const [pathname] = request.url.split('?');

    if (this.staticFileList.some(el => el.replaceAll('\\', '/') === pathname)) {
      reply.sendFile(pathname, getCacheOptions(pathname));
    } else if (typeof this.nuxtListener === 'function') {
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
}
