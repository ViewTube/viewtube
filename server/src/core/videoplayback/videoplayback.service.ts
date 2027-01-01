import { BadGatewayException, BadRequestException, Injectable, Logger } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { PassThrough, Readable } from 'node:stream';
import { URL } from 'node:url';
import {
  egressConfigured,
  egressDispatcher,
  isKnownExit
} from 'server/common/playback/egress.client';
import { PlaybackStore } from 'server/common/playback/playback.store';
import {
  RELOAD_RESPONSE,
  UMP_CONTENT_TYPE,
  UMP_RELOAD_PLAYER_RESPONSE,
  UMP_SABR_ERROR,
  watchUmpParts
} from 'server/common/playback/ump';
import { isHostAllowed } from 'server/common/proxy-allowlist';
import { ViewTubeRequest } from 'server/common/viewtube-request';
import { vtFetch } from 'server/common/vtFetch';
import { StreamLimiter } from 'server/limits/stream-limiter';
import { visitorOf } from 'server/limits/visitor';
import { ExitWatch, type Playback } from './exit-watch';

/** The player gives up after about 4 seconds of errors, but waits 10 for a late answer. */
const EXIT_ANSWER_TIMEOUT_MS = 5000;
/** A response that stops half way and stays silent this long has lost its exit. */
const EXIT_STALL_TIMEOUT_MS = 10000;
/** YouTube's error answers are about 45 bytes, so this much shows whether a response is one. */
const HELD_BYTES = 256;
/** More than a response, so that a slow viewer does not slow down reading from the exit. */
const BUFFERED_BYTES = 16 * 1024 * 1024;
/** After this long YouTube ends a session by itself, which is not the exit's fault. */
const EXIT_TO_BLAME_MS = 3600000;

@Injectable()
export class VideoplaybackService {
  constructor(
    private readonly logger: Logger,
    private streamLimiter: StreamLimiter,
    private readonly playbackStore: PlaybackStore,
    private readonly exitWatch: ExitWatch
  ) {}

  /**
   * The playback a stream request belongs to, if the video was opened on an exit. `moved` means
   * the video has to be opened again before anything else is sent.
   */
  private async playbackOf(
    url: URL
  ): Promise<{ playback?: Playback; openedAt?: number; moved?: boolean; direct?: boolean }> {
    const exit = url.searchParams.get('__egress');
    const trace = url.searchParams.get('__trace');
    if (!egressConfigured() || !trace) return {};
    if (!/^[\w-]{12}$/.test(trace)) throw new BadRequestException('Invalid __trace parameter');

    const { info, moved } = await this.playbackStore.traceState(trace);
    if (!exit) return { direct: !!info && !info.exit };
    // Without this check the parameter would let anyone pick where a request leaves from.
    if (!(await isKnownExit(exit))) throw new BadRequestException('Invalid __egress parameter');
    if (!info || info.exit !== exit) return {};

    return { playback: { trace, exit, videoId: info.videoId }, openedAt: info.openedAt, moved };
  }

  private sendReload(reply: FastifyReply): void {
    reply.header('content-type', UMP_CONTENT_TYPE).status(200).send(RELOAD_RESPONSE);
  }

  /**
   * Passes a response through while reading what it says about the exit. Resolves once enough of
   * it has arrived to tell an error answer from media, with `failed` for the former.
   */
  private watchResponse(
    body: Readable,
    playback: Playback,
    openedAt: number
  ): Promise<{ stream: Readable; failed?: string }> {
    const stream = new PassThrough({ highWaterMark: BUFFERED_BYTES });
    let held: Array<Buffer> | null = [];
    let bytes = 0;
    let firstByteAt = 0;
    let waitedForViewer = false;
    let finished = false;
    let failed: string | undefined;

    const watch = watchUmpParts(type => {
      if (type === UMP_SABR_ERROR) failed = 'sabr error';
      if (type === UMP_RELOAD_PLAYER_RESPONSE && Date.now() - openedAt < EXIT_TO_BLAME_MS) {
        failed = 'reload requested';
      }
    });

    return new Promise(resolve => {
      const release = () => {
        if (!held) return;
        for (const chunk of held) stream.write(chunk);
        held = null;
        resolve({ stream });
      };

      body.on('data', (chunk: Buffer) => {
        firstByteAt ||= performance.now();
        bytes += chunk.length;
        watch(chunk);
        if (held) {
          held.push(chunk);
          if (bytes >= HELD_BYTES) release();
        } else if (!stream.write(chunk)) {
          waitedForViewer = true;
          body.pause();
          stream.once('drain', () => body.resume());
        }
      });
      const measure = () => {
        if (waitedForViewer || !firstByteAt) return;
        void this.exitWatch.measured(playback, bytes, performance.now() - firstByteAt);
      };

      body.on('end', () => {
        finished = true;
        const small = !!held;
        for (const chunk of held ?? []) stream.write(chunk);
        held = null;
        stream.end();
        // Nothing has been sent yet, so the caller can still answer with something else.
        if (small) return resolve({ stream, failed });
        if (failed) void this.exitWatch.failed(playback, failed);
        else measure();
      });
      let viewerLeft = false;
      body.on('error', error => {
        finished = true;
        release();
        stream.destroy(error);
        // The player asks again, and that request gets the reload.
        if (!viewerLeft) void this.exitWatch.failed(playback, String(error?.message ?? error));
      });
      // Unread data of an abandoned download would otherwise stay in the kernel's buffers.
      stream.on('close', () => {
        // On a slow exit the player gives up on most requests, so those count as well.
        if (!finished && !failed) measure();
        viewerLeft = true;
        body.destroy();
      });
    });
  }

  async proxyStream(request: ViewTubeRequest, reply: FastifyReply): Promise<void> {
    let requestUrl = request.url;

    // URL constructor expects valid url
    if (!requestUrl.startsWith('http')) {
      requestUrl = `https://example.com${requestUrl}`;
    }
    const oldUrl = new URL(requestUrl);
    const urlHost = oldUrl.searchParams.get('__host');

    if (!urlHost) {
      throw new BadRequestException('__host parameter is required');
    }

    let newUrl: URL;
    try {
      newUrl = new URL(`https://${urlHost}/videoplayback`);
    } catch {
      throw new BadRequestException('Invalid __host parameter');
    }

    if (
      newUrl.hostname !== urlHost.toLowerCase() ||
      !isHostAllowed(newUrl.hostname, ['googlevideo.com'])
    ) {
      throw new BadRequestException('Invalid __host parameter');
    }

    const { playback, openedAt, moved, direct } = await this.playbackOf(oldUrl);

    try {
      for (const [key, value] of oldUrl.searchParams as any) {
        if (key !== '__egress' && key !== '__trace') newUrl.searchParams.append(key, value);
      }

      const rawHeaders = request.raw.headers;
      const isSabrRequest = request.raw.method === 'POST';

      const headers: Record<string, string> = {
        'accept-language': rawHeaders['accept-language'],
        'accept-encoding': rawHeaders['accept-encoding'],
        'user-agent': rawHeaders['user-agent'],
        origin: 'https://www.youtube.com',
        referer: 'https://www.youtube.com/'
      };

      // SABR carries its byte range in the body; a Range header too gets a 206 the UMP
      // parser can't read.
      if (!isSabrRequest) {
        headers.range = rawHeaders.range;
      } else {
        headers['content-type'] = 'application/x-protobuf';
      }

      if (moved && isSabrRequest) return this.sendReload(reply);

      let fetchResponse: Awaited<ReturnType<typeof vtFetch>>;
      try {
        fetchResponse = await vtFetch(newUrl.toString(), {
          method: request.raw.method,
          headers,
          body: isSabrRequest ? (request.body as Buffer) : undefined,
          dispatcher: playback && egressDispatcher(playback.exit, playback.trace),
          headersTimeout: playback ? EXIT_ANSWER_TIMEOUT_MS : undefined,
          bodyTimeout: playback ? EXIT_STALL_TIMEOUT_MS : undefined,
          useProxy: !direct
        });
      } catch (error) {
        // An exit's failure is never passed on: the player would give up on the video.
        const message = String(error?.message ?? error);
        if (playback && isSabrRequest && (await this.exitWatch.failed(playback, message))) {
          return this.sendReload(reply);
        }
        throw error;
      }

      let body: Readable = fetchResponse.body;
      if (playback && isSabrRequest && fetchResponse.statusCode === 200) {
        const watched = await this.watchResponse(fetchResponse.body, playback, openedAt);
        if (watched.failed && (await this.exitWatch.failed(playback, watched.failed))) {
          return this.sendReload(reply);
        }
        body = watched.stream;
      }

      // SABR responses have no content-length; forwarding the missing header would make
      // Fastify send an empty one, which browsers reject.
      const forwarded = [
        'content-length',
        'content-type',
        'content-disposition',
        'accept-ranges',
        'content-range'
      ];
      for (const header of forwarded) {
        const value = fetchResponse.headers[header];
        if (value !== undefined) reply.header(header, value);
      }

      if (fetchResponse.headers['location']) {
        const newLocation = new URL(fetchResponse.headers['location'].toString());

        newLocation.searchParams.delete('__host');

        const searchParams = new URLSearchParams();
        for (const [key, value] of newLocation.searchParams) {
          searchParams.append(key, value);
        }
        searchParams.append('__host', newLocation.host);
        for (const name of ['__egress', '__trace']) {
          const value = oldUrl.searchParams.get(name);
          if (value) searchParams.append(name, value);
        }
        reply.header('location', `/api/videoplayback?${searchParams.toString()}`);
      }

      reply
        .status(fetchResponse.statusCode)
        .send(this.streamLimiter.limit(visitorOf(request), body));
    } catch (error) {
      this.logger.error(`Videoplayback proxy failed for ${urlHost}`, error);
      throw new BadGatewayException({
        message: `Failed to proxy videoplayback from ${urlHost}`,
        description: 'YouTube could not be reached'
      });
    }
  }
}
