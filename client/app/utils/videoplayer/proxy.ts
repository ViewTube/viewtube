import { googlevideoRegex } from '~/utils/googlevideoRegex';

/** Swaps the googlevideo host for the proxy origin; segment URLs keep their own path. */
export const proxyManifest = (manifest: string, proxyOrigin: string): string => {
  const proxied = manifest.replace(googlevideoRegex, proxyOrigin);
  return `data:application/dash+xml;charset=utf-8;base64,${toBase64(proxied)}`;
};

/** Absolute, because googlevideo parses it with `new URL()` and no base. */
export const rewriteSabrHost = (streamingUrl: string, videoPlaybackProxy: string): string => {
  const url = new URL(streamingUrl);
  const params = new URLSearchParams(url.searchParams);
  params.set('__host', url.host);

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
