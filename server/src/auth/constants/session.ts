const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** A session ends after this long without a request. */
export const SESSION_IDLE_TTL = 7 * DAY;

/** A session ends this long after the login, however active it is. */
export const SESSION_ABSOLUTE_TTL = 365 * DAY;

/** `lastActiveAt` is written at most this often, which saves a write per request. */
export const SESSION_TOUCH_INTERVAL = 10 * MINUTE;
