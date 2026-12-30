import { SessionRecord } from '@nestjs/authentication';
import { FastifyRequest } from 'fastify';

export interface ViewTubeRequest extends FastifyRequest {
  user?: {
    id: string;
    username: string;
  };
  session?: SessionRecord;
}
