import type { components } from './api.schema';

export {
  CSP_NONCE_HEADER,
  MIN_PASSWORD_LENGTH,
  SESSION_COOKIE_NAMES,
  VISITOR_ADDRESS_HEADER
} from './constants';
export { ApiErrorDto } from './dto/api/error.dto';
export { getSecondsFromTimestamp, getTimestampFromSeconds } from './util';

export type ApiDto<T extends keyof components['schemas']> = components['schemas'][T];
