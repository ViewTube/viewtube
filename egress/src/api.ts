import Fastify, { type FastifyInstance } from 'fastify';
import { CAPABILITIES, IMPLEMENTATION } from './contract.ts';
import { isExitId } from './exits.ts';
import type { Log } from './log.ts';
import { contractState, REPORT_KINDS, type Exit, type Pool, type ReportKind } from './pool.ts';

const BODY_LIMIT = 2000;

type Options = {
  log: Log;
  version: string;
  proxyPort: number;
  ready: () => boolean;
  onReport: (exit: Exit) => void;
};
type Report = { kind: ReportKind; videoId: string; trace: string };

/** The HTTP API of openapi.yaml. Errors are `{ message }`, whatever raised them. */
export const createApi = (pool: Pool, options: Options) => {
  const api: FastifyInstance = Fastify({ bodyLimit: BODY_LIMIT });

  api.setNotFoundHandler((_request, reply) => reply.code(404).send({ message: 'not found' }));
  api.setErrorHandler<Error & { statusCode?: number }>((error, _request, reply) => {
    const status = error.statusCode ?? 500;
    return reply.code(status).send({ message: status < 500 ? error.message : 'internal error' });
  });

  api.get('/v1/status', () => ({
    ready: options.ready(),
    implementation: IMPLEMENTATION,
    version: options.version,
    capabilities: CAPABILITIES,
    proxy: { protocol: 'socks5', port: options.proxyPort }
  }));

  api.get('/v1/exits', () => {
    const now = Date.now();
    return {
      exits: pool.listed().map(exit => ({
        id: exit.id,
        country: exit.country,
        city: exit.city,
        state: contractState(exit.state),
        mbps: exit.mbps ?? 0,
        load: Math.round(pool.load(exit, now) * 100) / 100
      }))
    };
  });

  api.post<{ Params: { id: string }; Body: Report }>(
    '/v1/exits/:id/reports',
    {
      schema: {
        body: {
          type: 'object',
          required: ['kind', 'videoId', 'trace'],
          properties: {
            kind: { type: 'string', enum: REPORT_KINDS },
            videoId: { type: 'string', maxLength: 20 },
            trace: { type: 'string', maxLength: 64 }
          }
        }
      }
    },
    (request, reply) => {
      const { id } = request.params;
      const exit = isExitId(id) ? pool.exits.get(id) : undefined;
      if (!exit || exit.state === 'candidate') {
        return reply.code(404).send({ message: 'unknown exit' });
      }
      const { kind, videoId, trace } = request.body;
      options.log('exit.report', { exit: exit.id, kind, trace, videoId });
      if (pool.report(exit, kind, Date.now())) options.onReport(exit);
      return reply.code(202).send();
    }
  );

  return api;
};
