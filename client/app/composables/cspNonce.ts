import { CSP_NONCE_HEADER } from '@viewtube/shared';

export const useCspNonce = (): string | undefined => {
  if (import.meta.server) return useRequestHeader(CSP_NONCE_HEADER);
  return document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
};
