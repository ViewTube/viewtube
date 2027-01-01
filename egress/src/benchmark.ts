import { socksDispatcher } from 'fetch-socks';
import { SabrStream, type SabrStreamEvents } from 'googlevideo/sabr-stream';
import { buildSabrFormat } from 'googlevideo/utils';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import vm from 'node:vm';
import { fetch as undiciFetch, type Dispatcher } from 'undici';
import { Constants, Innertube, Log, Platform, UniversalCache, type Types } from 'youtubei.js';
import { errorText } from './log.ts';
import type { CheckOutcome } from './pool.ts';

Log.setLevel(Log.Level.NONE);

// youtubei.js needs an evaluator to decipher stream URLs. `data.output` is a function body.
Platform.shim.eval = async (data: Types.BuildScriptResult) =>
  vm.runInNewContext(`(function(){${data.output}})()`, Object.create(null), { timeout: 5000 });

const PLAY_SECONDS = 30;
const PLAY_LIMIT_MS = 45000;
const HEIGHT = 1080;
const CONNECTIONS = 5;
const REFUSALS_ALLOWED = 1;
const PAUSE_MS = 3000;
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';

export type BenchmarkResult = {
  outcome: CheckOutcome;
  video?: string;
  openMs?: number;
  mbps?: number;
  reachedSeconds?: number;
  refused: number;
  opens: number;
  detail?: string;
};

type Options = {
  exit: string;
  proxyPort: number;
  password: string;
  videos: string[];
  minMbps: number;
};

type Opened = 'ok' | 'refused' | 'unplayable';

/** What decides a benchmark once its parts are known. */
export const verdict = (
  refused: number,
  played: { reachedSeconds: number; mbps: number } | undefined,
  minMbps: number
): CheckOutcome => {
  if (refused > REFUSALS_ALLOWED) return 'login-required';
  if (!played) return 'error';
  if (played.reachedSeconds <= 0) return 'no-media';
  if (played.reachedSeconds < PLAY_SECONDS || played.mbps < minMbps) return 'slow';
  return 'ok';
};

/**
 * Opens a gated video through the exit, streams its first seconds without a token, which YouTube
 * allows for about a minute, and then opens it over further connections, because YouTube refuses
 * connections rather than exits.
 */
export const benchmark = async (options: Options): Promise<BenchmarkResult> => {
  const trace = `check-${randomBytes(6).toString('base64url')}`;
  const connection = () =>
    socksDispatcher(
      {
        type: 5,
        host: '127.0.0.1',
        port: options.proxyPort,
        userId: `${options.exit}/${trace}`,
        password: options.password
      },
      { connect: { timeout: 15000 } }
    ) as unknown as Dispatcher;
  let dispatcher = connection();

  const viaExit = async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const body =
      init?.body ?? (request && request.method !== 'GET' ? await request.arrayBuffer() : undefined);
    return undiciFetch(request ? request.url : String(input), {
      method: init?.method ?? request?.method ?? (body ? 'POST' : 'GET'),
      headers: (init?.headers ?? request?.headers) as never,
      body: body as never,
      signal: init?.signal ?? undefined,
      dispatcher
    }) as unknown as Promise<Response>;
  };

  const result: BenchmarkResult = { outcome: 'error', refused: 0, opens: 0 };
  try {
    const client = await Innertube.create({
      cache: new UniversalCache(false),
      enable_session_cache: false,
      lang: 'en',
      fetch: viaExit as typeof fetch
    });

    const open = async (videoId: string) => {
      result.opens++;
      try {
        const info = await client.getBasicInfo(videoId);
        const status = info.playability_status?.status;
        if (status === 'OK' && info.streaming_data?.server_abr_streaming_url)
          return { opened: 'ok' as Opened, info };
        if (status === 'LOGIN_REQUIRED') return { opened: 'refused' as Opened };
        result.detail = `${videoId}: ${status ?? 'no stream'}`;
        return { opened: 'unplayable' as Opened };
      } catch (error) {
        if (!/\b403\b/.test(errorText(error))) throw error;
        result.detail = 'HTTP 403 for the player request';
        return { opened: 'refused' as Opened };
      }
    };

    let played: { reachedSeconds: number; mbps: number } | undefined;
    for (const videoId of options.videos) {
      const startedAt = performance.now();
      const { opened, info } = await open(videoId);
      if (opened === 'refused') {
        result.refused++;
        break;
      }
      if (opened === 'unplayable' || !info) {
        await sleep(PAUSE_MS);
        continue;
      }
      result.video = videoId;
      result.openMs = Math.round(performance.now() - startedAt);
      played = await play(client, info, videoId, viaExit as typeof fetch);
      result.mbps = Math.round(played.mbps * 10) / 10;
      result.reachedSeconds = Math.round(played.reachedSeconds * 10) / 10;
      break;
    }

    for (let extra = 1; extra < CONNECTIONS && result.refused <= REFUSALS_ALLOWED; extra++) {
      await sleep(PAUSE_MS);
      await dispatcher.close().catch(() => {});
      dispatcher = connection();
      const { opened } = await open(options.videos[extra % options.videos.length]);
      if (opened === 'refused') result.refused++;
    }
    result.outcome = verdict(result.refused, played, options.minMbps);
  } catch (error) {
    result.outcome = 'error';
    result.detail = errorText(error);
  } finally {
    await dispatcher.destroy().catch(() => {});
  }
  return result;
};

type VideoInfo = Awaited<ReturnType<Innertube['getBasicInfo']>>;

const play = async (
  client: Innertube,
  info: VideoInfo,
  videoId: string,
  fetch: typeof globalThis.fetch
) => {
  const ustreamerConfig =
    info.player_config?.media_common_config?.media_ustreamer_request_config
      ?.video_playback_ustreamer_config;
  const streaming = info.streaming_data;
  if (!ustreamerConfig || !streaming?.server_abr_streaming_url)
    return { reachedSeconds: 0, mbps: 0 };

  let bytes = 0;
  let transferMs = 0;
  const stream = new SabrStream({
    videoId,
    fetchFunction: (async (input: string | URL | Request, init?: RequestInit) => {
      const response = await fetch(input, {
        ...init,
        headers: {
          ...(init?.headers as Record<string, string>),
          'user-agent': USER_AGENT,
          origin: 'https://www.youtube.com',
          referer: 'https://www.youtube.com/'
        }
      });
      // Only time spent receiving counts, not the pauses YouTube asks for between responses.
      let counted = performance.now();
      const count = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          transferMs += performance.now() - counted;
          counted = performance.now();
          controller.enqueue(chunk);
        }
      });
      return new Response(response.body?.pipeThrough(count), {
        status: response.status,
        headers: response.headers
      });
    }) as typeof globalThis.fetch,
    serverAbrStreamingUrl: await client.session.player!.decipher(
      streaming.server_abr_streaming_url
    ),
    videoPlaybackUstreamerConfig: ustreamerConfig,
    formats: streaming.adaptive_formats.map(format => buildSabrFormat(format as never)),
    clientInfo: {
      clientName: Number(
        Constants.CLIENT_NAME_IDS[
          client.session.context.client.clientName as keyof typeof Constants.CLIENT_NAME_IDS
        ]
      ),
      clientVersion: client.session.context.client.clientVersion
    }
  });

  // The stream's own end times are those of the whole video, so progress comes from its segments.
  type Tracks = Parameters<SabrStreamEvents['trackStateUpdate']>[0];
  let tracks: Tracks | undefined;
  stream.on('trackStateUpdate', collection => (tracks = collection));
  const endOf = (track: Tracks['video']) =>
    Math.max(0, ...[...track.trackedSegments.values()].map(segment => segment.endTimeMs));
  const reached = () => (tracks ? Math.min(endOf(tracks.video), endOf(tracks.audio)) / 1000 : 0);
  let best = 0;
  const poll = setInterval(() => {
    best = Math.max(best, reached());
    if (best >= PLAY_SECONDS) stream.abort().catch(() => {});
  }, 100);
  const limit = setTimeout(() => stream.abort().catch(() => {}), PLAY_LIMIT_MS);
  const drain = async (readable: ReadableStream) => {
    for await (const _ of readable as unknown as AsyncIterable<unknown>);
  };
  try {
    const { videoStream, audioStream } = stream.start({
      isPostLiveDvr: false,
      maxRetries: 1,
      videoFormat: formats => {
        const videos = formats
          .filter(format => format.width)
          .sort((a, b) => (a.height ?? 0) - (b.height ?? 0));
        return videos.findLast(format => (format.height ?? 0) <= HEIGHT) ?? videos[0];
      },
      audioFormat: formats => formats.find(format => !format.width)
    } as Parameters<SabrStream['start']>[0]);
    await Promise.all([drain(videoStream), drain(audioStream)]);
  } catch {
    // An abort ends the streams with an error; what was reached is what counts.
  } finally {
    clearInterval(poll);
    clearTimeout(limit);
    best = Math.max(best, reached());
  }
  return { reachedSeconds: best, mbps: transferMs ? (bytes * 8) / transferMs / 1000 : 0 };
};
