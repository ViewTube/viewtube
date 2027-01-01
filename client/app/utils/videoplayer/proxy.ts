import { googlevideoRegex } from '~/utils/googlevideoRegex';

/** Swaps the googlevideo host for the proxy origin; segment URLs keep their own path. */
export const proxyManifest = (manifest: string, proxyOrigin: string): string => {
  const proxied = manifest.replace(googlevideoRegex, proxyOrigin);
  return `data:application/dash+xml;charset=utf-8;base64,${toBase64(proxied)}`;
};

/** Where the server sends the stream from, and the name of this playback in its logs. */
export interface SabrRoute {
  egress?: string;
  trace?: string;
}

/**
 * Absolute, because googlevideo parses it with `new URL()` and no base. The route goes on every
 * URL: YouTube only serves a video's stream to the address that opened it.
 */
export const rewriteSabrHost = (
  streamingUrl: string,
  videoPlaybackProxy: string,
  route: SabrRoute = {}
): string => {
  const url = new URL(streamingUrl);
  const params = new URLSearchParams(url.searchParams);
  params.set('__host', url.host);
  if (route.egress) params.set('__egress', route.egress);
  if (route.trace) params.set('__trace', route.trace);

  const proxy = new URL(videoPlaybackProxy, window.location.origin);
  proxy.search = params.toString();
  return proxy.toString();
};

/** Matches segment URLs by shape rather than host, because the host may already be the proxy. */
export const isGoogleVideoURL = (url: string): boolean => {
  if (url.startsWith('sabr://')) return true;

  const [path = '', query = ''] = url.split('?');
  if (path.endsWith('/videoplayback')) {
    const params = new URLSearchParams(query);
    return (
      params.get('source') === 'youtube' ||
      ['sabr', 'lsig', 'expire'].some(param => params.has(param))
    );
  }
  return path.includes('/videoplayback/');
};

/** SABR manifests carry `sabr://` BaseURLs, so there is no host to rewrite. */
export const toManifestDataUri = (manifest: string): string =>
  `data:application/dash+xml;charset=utf-8;base64,${toBase64(manifest)}`;

/** btoa() throws on any code point above U+00FF; manifests can carry non-Latin1 labels. */
const toBase64 = (value: string): string => {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};
