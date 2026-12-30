import { SESSION_COOKIE_NAMES } from '@viewtube/shared';

/** The session cookie of the page request. It is HttpOnly, so this only finds it during SSR. */
export const useSessionCookie = () =>
  Object.values(SESSION_COOKIE_NAMES)
    .map(name => ({ name, value: useCookie(name).value }))
    .find(({ value }) => value);
