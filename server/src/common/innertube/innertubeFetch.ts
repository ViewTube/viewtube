import { Request, RequestInit } from 'undici';
import {
  currentTrace,
  egressDispatcher,
  isKnownExit,
  recheckEgress
} from '../playback/egress.client';
import { vtFetch } from '../vtFetch';

/**
 * The fetch of one Innertube client. With an exit, everything that client sends leaves through it,
 * under the trace of the playback it is sent for.
 */
export const innertubeFetchThrough =
  (exit?: string) =>
  async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    try {
      return await innertubeFetch(input, init, exit);
    } catch (error) {
      if (!exit) throw error;
      await recheckEgress();
      if (await isKnownExit(exit)) throw error;
      // The egress is gone, and with it this client's exit.
      return innertubeFetch(input, init);
    }
  };

const innertubeFetch = async (
  input: string | URL | Request,
  init?: RequestInit,
  exit?: string
): Promise<Response> => {
  if (typeof init !== 'object') {
    init = {};
  }

  let url: string;

  if (typeof input === 'string') {
    url = input;
  } else if (input instanceof URL) {
    url = input.href;
  } else {
    url = input.url;
  }

  let method = 'GET';

  if (init?.method) {
    method = init.method.toUpperCase();
  } else if (input instanceof Request) {
    method = input.method.toUpperCase();
  } else if (init?.body) {
    method = 'POST';
  }

  return vtFetch.rawFetch(url, {
    ...(typeof input === 'string' ? {} : input),
    ...init,
    method,
    headers: init?.headers,
    body: init?.body,
    dispatcher: exit ? egressDispatcher(exit, currentTrace()) : undefined,
    useProxy: true
  }) as Promise<Response>;
};
