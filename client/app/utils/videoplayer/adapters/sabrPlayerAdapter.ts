import {
  SabrUmpProcessor,
  type RequestFilter,
  type ResponseFilter,
  type SabrPlayerAdapter,
  type SabrRequestMetadata,
  type UmpProcessingResult
} from 'googlevideo/sabr-streaming-adapter';
import type { SabrFormat } from 'googlevideo/shared-types';
import {
  createSegmentCacheKeyFromMetadata,
  getUniqueFormatId,
  type CacheManager,
  type RequestMetadataManager
} from 'googlevideo/utils';
import shaka from 'shaka-player/dist/shaka-player.compiled';
import { isGoogleVideoURL, rewriteSabrHost, type SabrRoute } from '../proxy';

/**
 * Marks a response with no media on a stream not flagged for attestation: the server pacing
 * itself. Shaka retries it, and sabrAdapter keeps it out of the UI.
 */
export const SABR_NO_MEDIA = 'SABR response carried no media';

/**
 * Marks a response with no media on a stream whose STREAM_PROTECTION_STATUS is above 1: YouTube
 * stops serving after about a minute unless the requests carry a token it accepts, and no retry
 * gets past that. See ../README.md.
 */
export const SABR_ATTESTATION_REQUIRED = 'YouTube requires attestation for this video';

/**
 * youtubei.js names audio representations `itag[-audioTrackId][-drc][-vb]`, but
 * googlevideo's `getUniqueFormatId` stops at `-drc`, so voice-boost formats would not resolve.
 */
const manifestFormatId = (format: SabrFormat): string => {
  const base = getUniqueFormatId(format);
  return !format.width && format.isVb ? `${base}-vb` : base;
};

/** `sabr` is included because Shaka looks up the scheme before request filters rewrite the URI. */
const SCHEMES = ['http', 'https', 'sabr'];

/** Shaka's scheme registry is global, so only the adapter that registered last unregisters. */
let schemeOwner: symbol | null = null;

/**
 * Bridges Shaka to googlevideo's SABR streaming adapter by owning Shaka's scheme handlers, which
 * decode UMP responses into media. Adapted from LuanRT/googlevideo's examples/sabr-shaka-example,
 * without its browser-extension proxy hooks.
 */
export class ShakaSabrPlayerAdapter implements SabrPlayerAdapter {
  /**
   * @param proxyEndpoint - Absolute `/api/videoplayback` URL. After a SABR redirect
   *   googlevideo calls the edge host directly, which CORS blocks, so every request is
   *   routed back through this.
   * @param route - Read for every request, because a reload can move the video to another exit.
   */
  constructor(
    private readonly proxyEndpoint: string,
    private readonly route: () => SabrRoute
  ) {}

  private player: shaka.Player | null = null;
  private requestMetadataManager?: RequestMetadataManager;
  private cacheManager?: CacheManager;
  private abortController?: AbortController;
  private requestFilter?: shaka.extern.RequestFilter;
  private responseFilter?: shaka.extern.ResponseFilter;
  private lastActiveVariant?: shaka.extern.Track;
  private readonly schemeToken = Symbol('sabr-scheme');
  private readonly sabrUris = new WeakMap<shaka.extern.Request, string>();

  initialize(
    player: shaka.Player,
    requestMetadataManager: RequestMetadataManager,
    cacheManager: CacheManager
  ): void {
    this.player = player;
    this.requestMetadataManager = requestMetadataManager;
    this.cacheManager = cacheManager;

    if (!shaka.net.HttpFetchPlugin.isSupported()) {
      throw new Error('SABR playback requires the Fetch API');
    }

    for (const scheme of SCHEMES) {
      shaka.net.NetworkingEngine.registerScheme(
        scheme,
        this.parseRequest.bind(this),
        shaka.net.NetworkingEngine.PluginPriority.PREFERRED
      );
    }
    schemeOwner = this.schemeToken;
  }

  getPlayerTime(): number {
    return this.requirePlayer().getMediaElement()?.currentTime || 0;
  }

  getPlaybackRate(): number {
    return this.requirePlayer().getPlaybackRate();
  }

  getBandwidthEstimate(): number {
    return this.requirePlayer().getStats().estimatedBandwidth;
  }

  /**
   * The requested format is used as is rather than looked up: getVariantTracks() omits
   * variants Shaka disabled after a failure, and an empty format list gets no media.
   */
  getActiveTrackFormats(
    activeFormat: SabrFormat,
    sabrFormats: SabrFormat[]
  ): { videoFormat?: SabrFormat; audioFormat?: SabrFormat } {
    const formatsById = new Map(sabrFormats.map(format => [manifestFormatId(format), format]));
    const active = this.activeVariant();

    // The other side comes from the active variant: variants are a cross product of the
    // two ladders, so any other match pairs arbitrarily.
    const otherSide = (id?: string | null) => (id ? formatsById.get(id) : undefined);

    return activeFormat.width
      ? { videoFormat: activeFormat, audioFormat: otherSide(active?.originalAudioId) }
      : { videoFormat: otherSide(active?.originalVideoId), audioFormat: activeFormat };
  }

  /** The last known variant stands in while Shaka reports none (disabled or mid-switch). */
  private activeVariant(): shaka.extern.Track | undefined {
    const current = this.requirePlayer()
      .getVariantTracks()
      .find(track => track.active);

    if (current) this.lastActiveVariant = current;
    return current ?? this.lastActiveVariant;
  }

  registerRequestInterceptor(interceptor: RequestFilter): void {
    const networkingEngine = this.requirePlayer().getNetworkingEngine();
    if (!networkingEngine) return;

    this.requestFilter = async (type, request, context) => {
      if (type !== shaka.net.NetworkingEngine.RequestType.SEGMENT) return;

      // Shaka runs filters again on a retry, when the URI is already the rewritten one.
      // googlevideo needs the original to build a new SABR request.
      if (request.uris[0].startsWith('sabr://')) this.sabrUris.set(request, request.uris[0]);
      const url = this.sabrUris.get(request) ?? request.uris[0];
      if (!isGoogleVideoURL(url)) return;

      const modified = await interceptor({
        url,
        method: request.method,
        headers: request.headers,
        body: request.body,
        segment: {
          getStartTime: () => context?.segment?.getStartTime() ?? null,
          isInit: () => !context?.segment
        }
      });

      if (!modified) return;

      request.uris = modified.url ? [modified.url] : request.uris;
      request.method = modified.method || request.method;
      request.headers = modified.headers || request.headers;
      request.body = modified.body || request.body;

      // fetch() sends an ArrayBuffer body without a content type, which the proxy rejects.
      if (request.method === 'POST' && request.body) {
        request.headers['content-type'] = 'application/x-protobuf';
      }
    };

    networkingEngine.registerRequestFilter(this.requestFilter);
  }

  registerResponseInterceptor(interceptor: ResponseFilter): void {
    const networkingEngine = this.requirePlayer().getNetworkingEngine();
    if (!networkingEngine) return;

    this.responseFilter = async (type, response, context) => {
      if (type !== shaka.net.NetworkingEngine.RequestType.SEGMENT) return;
      if (!isGoogleVideoURL(response.uri)) return;

      const modified = await interceptor({
        url: response.originalRequest.uris[0],
        method: response.originalRequest.method,
        headers: response.headers,
        data: response.data,
        // Follows SABR's redirect to the host that actually serves media.
        makeRequest: async (url: string, headers: Record<string, string>) => {
          const { retryParameters } = this.requirePlayer().getConfiguration().streaming;
          const followup = shaka.net.NetworkingEngine.makeRequest([url], retryParameters);
          Object.assign(followup.headers, headers);

          const followupResponse = await networkingEngine.request(type, followup, context).promise;

          return {
            url: followupResponse.uri,
            method: followupResponse.originalRequest.method,
            headers: followupResponse.headers,
            data: followupResponse.data
          };
        }
      });

      if (!modified) return;

      response.data = modified.data ?? response.data;
      Object.assign(response.headers, modified.headers);
    };

    networkingEngine.registerResponseFilter(this.responseFilter);
  }

  dispose(): void {
    this.abortController?.abort();
    this.abortController = undefined;
    this.lastActiveVariant = undefined;

    if (!this.player) return;

    const networkingEngine = this.player.getNetworkingEngine();
    if (networkingEngine && this.requestFilter && this.responseFilter) {
      networkingEngine.unregisterRequestFilter(this.requestFilter);
      networkingEngine.unregisterResponseFilter(this.responseFilter);
    }

    if (schemeOwner === this.schemeToken) {
      for (const scheme of SCHEMES) shaka.net.NetworkingEngine.unregisterScheme(scheme);
      schemeOwner = null;
    }

    this.player = null;
  }

  private toProxied(url: string): string {
    if (!URL.canParse(url, window.location.origin)) return url;

    const target = new URL(url, window.location.origin);
    if (!target.hostname.endsWith('.googlevideo.com')) return url;

    return rewriteSabrHost(url, this.proxyEndpoint, this.route());
  }

  private requirePlayer(): shaka.Player {
    if (!this.player) throw new Error('SABR player adapter used before initialize()');
    return this.player;
  }

  private parseRequest(
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    config: shaka.extern.SchemePluginConfig
  ): shaka.extern.IAbortableOperation<shaka.extern.Response> {
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) headers.append(key, value);

    const controller = new AbortController();
    this.abortController = controller;

    const abortStatus = { canceled: false, timedOut: false };

    const pending = this.request(
      uri,
      request,
      requestType,
      {
        body: (request.body as BodyInit) || undefined,
        headers,
        method: request.method,
        signal: controller.signal,
        credentials: request.allowCrossSiteCredentials ? 'include' : undefined
      },
      controller,
      abortStatus,
      progressUpdated,
      headersReceived,
      config.minBytesForProgressEvents || 0
    );

    const operation = new shaka.util.AbortableOperation(pending, () => {
      abortStatus.canceled = true;
      controller.abort();
      return Promise.resolve();
    });

    const timeoutMs = request.retryParameters.timeout;
    if (timeoutMs) {
      const timer = new shaka.util.Timer(() => {
        abortStatus.timedOut = true;
        controller.abort();
      });
      timer.tickAfter(timeoutMs / 1000);
      operation.finally(() => timer.stop());
    }

    return operation;
  }

  private async request(
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    init: RequestInit,
    abortController: AbortController,
    abortStatus: { canceled: boolean; timedOut: boolean },
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    minBytes: number
  ): Promise<shaka.extern.Response> {
    try {
      const requestMetadata = this.requestMetadataManager?.getRequestMetadata(uri);

      if (requestMetadata) {
        const cached = await this.readFromCache(
          requestMetadata,
          uri,
          request,
          requestType,
          progressUpdated,
          headersReceived
        );
        if (cached) return cached;
      }

      // Proxied here, not in request.uris: the URI keys googlevideo's request metadata.
      const response = await fetch(this.toProxied(uri), init);
      headersReceived(headersToObject(response.headers));

      // A rejected request still comes back as an empty UMP response; report its status
      // rather than parsing it.
      if (!response.ok) {
        return makeShakaResponse(
          headersToObject(response.headers),
          await response.arrayBuffer(),
          response.status,
          uri,
          response.url,
          request,
          requestType
        );
      }

      const isUmp =
        requestMetadata &&
        init.method !== 'HEAD' &&
        response.headers.get('content-type') === 'application/vnd.yt-ump';

      if (isUmp) {
        return await this.readUmpResponse(
          response,
          requestMetadata,
          uri,
          request,
          requestType,
          progressUpdated,
          abortController,
          minBytes
        );
      }

      const startedAt = Date.now();
      const arrayBuffer = await response.arrayBuffer();
      progressUpdated(Date.now() - startedAt, arrayBuffer.byteLength, 0);

      return makeShakaResponse(
        headersToObject(response.headers),
        arrayBuffer,
        response.status,
        uri,
        response.url,
        request,
        requestType
      );
    } catch (error) {
      if (abortStatus.canceled) {
        throw new shaka.util.Error(
          shaka.util.Error.Severity.RECOVERABLE,
          shaka.util.Error.Category.NETWORK,
          shaka.util.Error.Code.OPERATION_ABORTED,
          uri,
          requestType
        );
      }
      if (abortStatus.timedOut) {
        throw new shaka.util.Error(
          shaka.util.Error.Severity.RECOVERABLE,
          shaka.util.Error.Category.NETWORK,
          shaka.util.Error.Code.TIMEOUT,
          uri,
          requestType
        );
      }
      throw new shaka.util.Error(
        shaka.util.Error.Severity.RECOVERABLE,
        shaka.util.Error.Category.NETWORK,
        shaka.util.Error.Code.HTTP_ERROR,
        uri,
        error,
        requestType
      );
    }
  }

  private async readFromCache(
    requestMetadata: SabrRequestMetadata,
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived
  ): Promise<shaka.extern.Response | null> {
    if (!requestMetadata.byteRange || !this.cacheManager) return null;

    const segmentKey = createSegmentCacheKeyFromMetadata(requestMetadata);
    const cached = requestMetadata.isInit
      ? this.cacheManager.getInitSegment(segmentKey)
      : this.cacheManager.getSegment(segmentKey);

    let buffer = cached?.buffer as ArrayBuffer | undefined;
    if (!buffer) return null;

    if (requestMetadata.isInit) {
      buffer = buffer.slice(requestMetadata.byteRange.start, requestMetadata.byteRange.end + 1);
    }

    const headers = {
      'content-type': requestMetadata.format?.mimeType?.split(';')[0] || '',
      'content-length': buffer.byteLength.toString(),
      'x-shaka-from-cache': 'true'
    };

    headersReceived(headers);
    progressUpdated(0, buffer.byteLength, 0);

    return makeShakaResponse(headers, buffer, 200, uri, uri, request, requestType);
  }

  private async readUmpResponse(
    response: Response,
    requestMetadata: SabrRequestMetadata,
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    abortController: AbortController,
    minBytes: number
  ): Promise<shaka.extern.Response> {
    const processor = new SabrUmpProcessor(requestMetadata, this.cacheManager);
    let lastTime = Date.now();

    const assertUsable = (result: UmpProcessingResult) => {
      const failed =
        !!requestMetadata.error || requestMetadata.streamInfo?.streamProtectionStatus?.status === 3;
      if (!result.data && failed && !requestMetadata.streamInfo?.sabrContextUpdate) {
        throw recoverableError('SABR server streaming error', requestMetadata);
      }
    };

    /** No media: the attestation gate if the stream is protected, the server pacing otherwise. */
    const noMediaError = () =>
      recoverableError(
        (requestMetadata.streamInfo?.streamProtectionStatus?.status ?? 1) > 1
          ? SABR_ATTESTATION_REQUIRED
          : SABR_NO_MEDIA,
        requestMetadata
      );

    // A response with only a redirect or context update has no media; the streaming adapter
    // reissues the request. Not extended to nextRequestPolicy/streamProtectionStatus: Shaka
    // fails an empty body for those as MP4 (error 3004), which hides the reason.
    const isDirectiveOnly = () =>
      requestMetadata.isSABR &&
      (requestMetadata.streamInfo?.redirect || requestMetadata.streamInfo?.sabrContextUpdate);

    const finish = (data?: Uint8Array) =>
      makeShakaResponse(
        headersToObject(response.headers),
        (data as BufferSource) ?? new ArrayBuffer(0),
        response.status,
        uri,
        response.url,
        request,
        requestType
      );

    if (!response.body) {
      const arrayBuffer = await response.arrayBuffer();
      progressUpdated(Date.now() - lastTime, arrayBuffer.byteLength, 0);

      const result = await processor.processChunk(new Uint8Array(arrayBuffer));
      if (result) {
        assertUsable(result);
        return finish(result.data);
      }
      if (isDirectiveOnly()) return finish();
      throw noMediaError();
    }

    const reader = response.body.getReader();
    let loaded = 0;
    let lastLoaded = 0;
    let contentLength: string | undefined;

    while (!abortController.signal.aborted) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        break;
      }

      if (chunk.done) {
        if (isDirectiveOnly()) return finish();
        throw noMediaError();
      }

      const result = await processor.processChunk(chunk.value);
      const segmentInfo = processor.getSegmentInfo();

      if (segmentInfo) {
        contentLength ??= segmentInfo.mediaHeader.segmentLengthBytes;
        loaded += segmentInfo.lastChunkSize || 0;
        segmentInfo.lastChunkSize = 0;
      }

      const now = Date.now();
      const chunkSize = loaded - lastLoaded;

      if ((now - lastTime > 100 && chunkSize >= minBytes) || result) {
        if (result) assertUsable(result);
        if (contentLength) {
          try {
            progressUpdated(
              now - lastTime,
              chunkSize,
              result ? 0 : parseInt(contentLength) - loaded
            );
          } catch {
            // Shaka throws if the operation was already torn down.
          } finally {
            lastLoaded = loaded;
            lastTime = now;
          }
        }
      }

      if (result) {
        abortController.abort();
        return finish(result.data);
      }
    }

    throw noMediaError();
  }
}

const headersToObject = (headers: Headers): Record<string, string> => {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key.trim()] = value;
  });
  return result;
};

const recoverableError = (message: string, info?: unknown) =>
  new shaka.util.Error(
    shaka.util.Error.Severity.RECOVERABLE,
    shaka.util.Error.Category.NETWORK,
    shaka.util.Error.Code.HTTP_ERROR,
    message,
    { info }
  );

const makeShakaResponse = (
  headers: Record<string, string>,
  data: BufferSource,
  status: number,
  uri: string,
  responseUrl: string,
  request: shaka.extern.Request,
  requestType: shaka.net.NetworkingEngine.RequestType
): shaka.extern.Response => {
  if (status >= 200 && status <= 299 && status !== 202) {
    return {
      uri: responseUrl || uri,
      originalUri: uri,
      data,
      status,
      headers,
      originalRequest: request,
      fromCache: !!headers['x-shaka-from-cache']
    };
  }

  let responseText: string | null = null;
  try {
    responseText = shaka.util.StringUtils.fromBytesAutoDetect(data);
  } catch {
    // Body was not text; the status alone is enough to report.
  }

  throw new shaka.util.Error(
    status === 401 || status === 403
      ? shaka.util.Error.Severity.CRITICAL
      : shaka.util.Error.Severity.RECOVERABLE,
    shaka.util.Error.Category.NETWORK,
    shaka.util.Error.Code.BAD_HTTP_STATUS,
    uri,
    status,
    responseText,
    headers,
    requestType,
    responseUrl
  );
};
