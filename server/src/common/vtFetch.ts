import { destr } from 'destr';
import undici, {
  Headers,
  type Dispatcher,
  type HeadersInit,
  type RequestInfo,
  type RequestInit,
  type Response
} from 'undici';
import { UrlObject } from 'url';
import { anyEgressDispatcher, egressConfigured } from './playback/egress.client';
import { getDispatcher, getProxyUrl, proxyEnabled } from './proxyAgent';

type VtFetchOptionsType = Omit<RequestOptionsType, 'method' | 'headers'> & {
  /**
   * For requests to YouTube: they leave through the egress if there is one, otherwise through
   * `VIEWTUBE_PROXY_URL` if that is set. A `dispatcher` binds the request to one exit instead.
   */
  useProxy?: boolean;
  method?: string;
  headers?: Record<string, string> | HeadersInit;
};

type RequestOptionsType = {
  dispatcher?: Dispatcher;
  signal?: AbortSignal;
} & Omit<Dispatcher.RequestOptions, 'origin' | 'path' | 'method' | 'signal'> &
  Partial<Pick<Dispatcher.RequestOptions, 'method'>>;

type VtFetchRawOptionsType = RequestInit & {
  useProxy?: boolean;
};

/** Where a request to YouTube leaves from when it is not bound to an exit. */
const youtubeDispatcher = async (): Promise<{ dispatcher?: Dispatcher; done: () => void }> => {
  if (egressConfigured()) return { dispatcher: await anyEgressDispatcher(), done: () => {} };
  if (!proxyEnabled()) return { done: () => {} };
  const { proxyAgent, done } = getDispatcher(getProxyUrl());
  return { dispatcher: proxyAgent, done };
};

type JsonFnType<T> = () => Promise<T>;
type ResponseBodyBaseType = Dispatcher.ResponseData['body'];
type ResponseBodyType<T> = Omit<ResponseBodyBaseType, 'json'> & { json: JsonFnType<T> };
type ResponseType<T> = Omit<Dispatcher.ResponseData, 'body'> & {
  body: ResponseBodyType<T>;
};

const vtFetch = async <T = any>(
  url: string | URL | UrlObject,
  options: VtFetchOptionsType = {}
): Promise<ResponseType<T>> => {
  if (!options) options = {};

  const { headers: rawHeaders, ...rawOptions } = options;

  const requestOptions: RequestOptionsType = {
    ...rawOptions,
    method: (options?.method as Dispatcher.HttpMethod) ?? 'GET'
  };

  let close = () => {};

  if (options.useProxy && !requestOptions.dispatcher) {
    const { dispatcher, done } = await youtubeDispatcher();
    close = done;
    if (dispatcher) requestOptions.dispatcher = dispatcher;
  }

  if (rawHeaders) {
    if (rawHeaders instanceof Headers) {
      const headers: Record<string, string> = {};
      for (const [key, value] of rawHeaders.entries()) {
        headers[key] = value;
      }
      requestOptions.headers = headers;
    } else {
      requestOptions.headers = rawHeaders as Record<string, string>;
    }
  }

  const response = (await undici.request(url, requestOptions)) as ResponseType<T>;

  const destrJson = async (): Promise<T> => {
    const data = await response.body.text();
    return destr(data);
  };

  response.body.json = destrJson;

  close();

  return response;
};

const vtFetchRaw = async (url: RequestInfo, options?: VtFetchRawOptionsType): Promise<Response> => {
  if (!options) options = {};
  const requestOptions = {
    ...options,
    method: options?.method ?? 'GET'
  };

  let close = () => {};

  if (requestOptions.useProxy && !requestOptions.dispatcher) {
    const { dispatcher, done } = await youtubeDispatcher();
    close = done;
    if (dispatcher) requestOptions.dispatcher = dispatcher;
  }

  const response = await undici.fetch(url, requestOptions);

  close();

  return response;
};

vtFetch.rawFetch = vtFetchRaw;

export { vtFetch };
