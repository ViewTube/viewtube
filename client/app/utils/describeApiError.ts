import { LIMITS_HELP_URL } from '@viewtube/shared';

/** What the server said about a failed request, because `error.message` is only the url and status. */
export const describeApiError = (
  error: unknown,
  fallback: string
): { message: string; helpUrl?: string } => {
  const { message, statusCode } =
    (error as { data?: { message?: string; statusCode?: number } })?.data ?? {};

  return {
    message: message ?? fallback,
    ...(statusCode === 429 && { helpUrl: LIMITS_HELP_URL })
  };
};
