export const MIN_PASSWORD_LENGTH = 8;

/** Browsers only accept the `__Host-` prefix over https. */
export const SESSION_COOKIE_NAMES = { secure: '__Host-sid', insecure: 'sid' } as const;
