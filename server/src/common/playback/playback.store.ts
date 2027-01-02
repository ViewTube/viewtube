import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { setTimeout as sleep } from 'node:timers/promises';
import { VTVideoInfoDto } from 'server/mapper/dto/vt-video-info.dto';

const PREFIX = 'playback';
const OPENING_SECONDS = 20;
const OPENING_POLL_MS = 200;
const TRACE_SECONDS = 12 * 3600;
const MOVED_SECONDS = 3600;
const MOVE_WINDOW_SECONDS = 600;
const SUSPECT_SECONDS = 120;
const SPEED_SECONDS = 600;

/** Adds a response to an exit's running sample. Answers with the speed once the sample is full. */
const ADD_TO_SPEED_SAMPLE = `
local bytes = redis.call('HINCRBY', KEYS[1], 'bytes', ARGV[1])
local ms = redis.call('HINCRBY', KEYS[1], 'ms', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[5])
if bytes < tonumber(ARGV[3]) then return {0, 0} end
redis.call('HSET', KEYS[1], 'bytes', 0, 'ms', 0)
local kbps = math.floor(bytes * 8 / math.max(ms, 1))
if kbps >= tonumber(ARGV[4]) then
  redis.call('HSET', KEYS[1], 'slow', 0)
  return {kbps, 0}
end
return {kbps, redis.call('HINCRBY', KEYS[1], 'slow', 1)}`;

export type TraceInfo = { videoId: string; exit?: string; openedAt: number; hadToken: boolean };

/**
 * What the processes of one server have to agree on about running playbacks. It is in Redis
 * because the requests of one playback reach any cluster worker.
 */
@Injectable()
export class PlaybackStore implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(configService: ConfigService) {
    this.redis = new Redis({
      host: configService.get('VIEWTUBE_REDIS_HOST'),
      port: configService.get<number>('VIEWTUBE_REDIS_PORT'),
      password: configService.get('VIEWTUBE_REDIS_PASSWORD'),
      maxRetriesPerRequest: 1
    });
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  async cachedVideo(id: string): Promise<VTVideoInfoDto | null> {
    const cached = await this.redis.get(`${PREFIX}:video:${id}`).catch(() => null);
    return cached ? JSON.parse(cached) : null;
  }

  async cacheVideo(video: VTVideoInfoDto, seconds: number): Promise<void> {
    await this.redis
      .set(`${PREFIX}:video:${video.id}`, JSON.stringify(video), 'EX', seconds)
      .catch(() => {});
  }

  /**
   * Opens a video once, however many requests ask for it at the same time. After a move the audio
   * and the video stream both ask again, and YouTube refuses them if they get two sessions.
   */
  async openOnce(id: string, open: () => Promise<VTVideoInfoDto>): Promise<VTVideoInfoDto> {
    const lock = `${PREFIX}:opening:${id}`;
    const mine = await this.redis.set(lock, 1, 'EX', OPENING_SECONDS, 'NX').catch(() => 'OK');
    if (mine) {
      try {
        return await open();
      } finally {
        await this.redis.del(lock).catch(() => {});
      }
    }

    for (let waited = 0; waited < OPENING_SECONDS * 1000; waited += OPENING_POLL_MS) {
      await sleep(OPENING_POLL_MS);
      const video = await this.cachedVideo(id);
      if (video) return video;
      if (!(await this.redis.exists(lock).catch(() => 0))) break;
    }
    return open();
  }

  async rememberTrace(trace: string, info: TraceInfo): Promise<void> {
    await this.redis
      .set(`${PREFIX}:trace:${trace}`, JSON.stringify(info), 'EX', TRACE_SECONDS)
      .catch(() => {});
  }

  /** What is known about a trace, and whether its video has to be opened again. */
  async traceState(trace: string): Promise<{ info: TraceInfo | null; moved: boolean }> {
    const [info, moved] = await this.redis
      .mget(`${PREFIX}:trace:${trace}`, `${PREFIX}:moved:${trace}`)
      .catch(() => [null, null]);
    return { info: info ? JSON.parse(info) : null, moved: !!moved };
  }

  /**
   * Marks a trace as moved and forgets the cached response that carries it, unless its video has
   * moved too often already. Returns how many moves that makes, 0 if this one is refused, or -1
   * if the other stream of the same playback has started the move already.
   */
  async moveTrace(trace: string, videoId: string, maxMoves: number): Promise<number> {
    try {
      const first = await this.redis.set(`${PREFIX}:moved:${trace}`, 1, 'EX', MOVED_SECONDS, 'NX');
      if (!first) return -1;

      const key = `${PREFIX}:moves:${videoId}`;
      const moves = await this.redis.incr(key);
      if (moves === 1) await this.redis.expire(key, MOVE_WINDOW_SECONDS);
      if (moves > maxMoves) {
        await this.redis.del(`${PREFIX}:moved:${trace}`);
        return 0;
      }

      const cached = await this.cachedVideo(videoId);
      if (cached?.sabr?.trace === trace) await this.redis.del(`${PREFIX}:video:${videoId}`);
      await this.redis.set(`${PREFIX}:movedfrom:${videoId}`, trace, 'EX', 60);
      return moves;
    } catch {
      return 0;
    }
  }

  /** The trace a video was moved away from in the last minute, for the log. */
  async movedFrom(videoId: string): Promise<string | undefined> {
    return (
      (await this.redis.getdel(`${PREFIX}:movedfrom:${videoId}`).catch(() => null)) ?? undefined
    );
  }

  /** Keeps new videos off an exit in every process until the egress has taken it out. */
  async suspectExit(exit: string): Promise<void> {
    const key = `${PREFIX}:suspects`;
    await this.redis
      .multi()
      .zremrangebyscore(key, 0, Date.now())
      .zadd(key, Date.now() + SUSPECT_SECONDS * 1000, exit)
      .exec()
      .catch(() => {});
  }

  async suspectExits(): Promise<Array<string>> {
    return this.redis.zrangebyscore(`${PREFIX}:suspects`, Date.now(), '+inf').catch(() => []);
  }

  /**
   * Speeds are measured over samples of `sampleBytes`, which several responses and workers fill
   * together. Returns the speed of a sample that this response completed, and how many slow
   * samples the exit has had in a row.
   */
  async addToSpeedSample(
    exit: string,
    bytes: number,
    milliseconds: number,
    sampleBytes: number,
    minMbps: number
  ): Promise<{ mbps: number; slowInARow: number } | null> {
    const result = (await this.redis
      .eval(
        ADD_TO_SPEED_SAMPLE,
        1,
        `${PREFIX}:speed:${exit}`,
        bytes,
        Math.ceil(milliseconds),
        sampleBytes,
        minMbps * 1000,
        SPEED_SECONDS
      )
      .catch(() => null)) as [number, number] | null;
    if (!result?.[0]) return null;
    return { mbps: result[0] / 1000, slowInARow: result[1] };
  }

  async forgetSpeed(exit: string): Promise<void> {
    await this.redis.del(`${PREFIX}:speed:${exit}`).catch(() => {});
  }
}
