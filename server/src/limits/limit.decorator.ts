import { SetMetadata } from '@nestjs/common';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { LimitKind } from './limits.service';

export interface LimitOptions {
  /** `null` if the route counts by itself. */
  kind: LimitKind | 'streams' | 'passwordChecks' | null;
  /** Requests for the same item only count once an hour. */
  item?: (request: ViewTubeRequest) => string;
  amount?: (request: ViewTubeRequest) => number;
}

export const LIMIT_KEY = 'limit';

/** Which limit a route counts against. Without it, that is `other`. */
export const Limit = (kind: LimitOptions['kind'], options: Omit<LimitOptions, 'kind'> = {}) =>
  SetMetadata(LIMIT_KEY, { kind, ...options } satisfies LimitOptions);
