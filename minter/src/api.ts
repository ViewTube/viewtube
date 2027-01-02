import Fastify, { type FastifyInstance } from 'fastify';
import { MintError, type Channel } from './channel.ts';
import { CAPABILITIES, IMPLEMENTATION, VIDEO_ID } from './contract.ts';

const RETRY_AFTER_SECONDS = 5;
const TRACE_LENGTH = 64;

/** The HTTP API of openapi.yaml. Errors are `{ message }`, whatever raised them. */
export const createApi = (channel: Pick<Channel, 'ready' | 'mint'>, version: string) => {
  const api: FastifyInstance = Fastify();

  api.setNotFoundHandler((_request, reply) => reply.code(404).send({ message: 'not found' }));
  api.setErrorHandler<Error & { statusCode?: number }>((error, _request, reply) => {
    if (error instanceof MintError) {
      return reply
        .code(503)
        .header('retry-after', RETRY_AFTER_SECONDS)
        .send({ message: error.message });
    }
    const status = error.statusCode ?? 500;
    return reply.code(status).send({ message: status < 500 ? error.message : 'internal error' });
  });

  api.get('/v1/status', () => ({
    ready: channel.ready,
    implementation: IMPLEMENTATION,
    version,
    capabilities: CAPABILITIES
  }));

  api.get<{ Params: { videoId: string }; Headers: { 'x-viewtube-trace'?: string } }>(
    '/v1/tokens/:videoId',
    {
      schema: {
        params: {
          type: 'object',
          required: ['videoId'],
          properties: { videoId: { type: 'string', pattern: VIDEO_ID.source } }
        },
        headers: { type: 'object', properties: { 'x-viewtube-trace': { type: 'string' } } }
      }
    },
    async request => {
      const trace = request.headers['x-viewtube-trace']?.slice(0, TRACE_LENGTH);
      const { token, expiresAt } = await channel.mint(request.params.videoId, trace);
      return { token, expiresAt: expiresAt.toISOString() };
    }
  );

  return api;
};
