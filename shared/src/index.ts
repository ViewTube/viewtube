import type { components } from './api.schema';

export { MIN_PASSWORD_LENGTH, SESSION_COOKIE_NAMES } from './constants';
export { ApiErrorDto } from './dto/api/error.dto';
export { getSecondsFromTimestamp, getTimestampFromSeconds, isHttps } from './util';

export type ApiDto<T extends keyof components['schemas']> = components['schemas'][T];
