import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_LIMIT_LEVEL, VISITOR_LIMITS, type LimitWindow } from '@viewtube/shared';
import Redis from 'ioredis';
import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { LimitReachedException } from './limit-reached.exception';
import { Visitor } from './visitor';

export type LimitKind = keyof typeof VISITOR_LIMITS | 'passwordChecks';

/** Protects the accounts, so it applies at every level. */
const PASSWORD_CHECKS: Array<LimitWindow> = [
  { max: 5, seconds: 60 },
  { max: 20, seconds: 3600 }
];

const COUNTED_THINGS: Record<LimitKind, string> = {
  videos: 'videos',
  dislikes: 'dislike counts',
  skipSegments: 'videos with SponsorBlock',
  searches: 'searches',
  lists: 'channel, playlist and comment requests',
  streamedBytes: 'bytes',
  suggestions: 'search suggestions',
  pages: 'pages',
  images: 'images',
  registrations: 'new accounts',
  subscriptions: 'new subscriptions',
  transfers: 'exports and uploads',
  other: 'requests',
  passwordChecks: 'password attempts'
};

const ITEM_SECONDS = 3600;

/**
 * Counts in every window, or in none of them if one is full.
 * KEYS: one counter per window. ARGV: the amount, then `max` and `seconds` of each window.
 * Returns the number of the full window and the seconds until it ends, or zeros.
 */
const TAKE = `
local full, wait = 0, 0
for i, key in ipairs(KEYS) do
  if tonumber(redis.call('GET', key) or 0) + tonumber(ARGV[1]) > tonumber(ARGV[i * 2]) then
    local ttl = redis.call('TTL', key)
    if ttl < 0 then ttl = tonumber(ARGV[i * 2 + 1]) end
    if ttl >= wait then full, wait = i, ttl end
  end
end
if full > 0 then return {full, wait} end
for i, key in ipairs(KEYS) do
  if redis.call('INCRBY', key, ARGV[1]) == tonumber(ARGV[1]) then
    redis.call('EXPIRE', key, ARGV[i * 2 + 1])
  end
end
return {0, 0}`;

/**
 * KEYS: when the next turn would be without a burst. ARGV: now, interval, burst, longest wait.
 * Returns the milliseconds until this turn, or -1 if that is too long.
 */
const TAKE_TURN = `
local now, interval = tonumber(ARGV[1]), tonumber(ARGV[2])
local turn = math.max(tonumber(redis.call('GET', KEYS[1]) or 0), now)
local wait = math.max(0, turn - now - (tonumber(ARGV[3]) - 1) * interval)
if wait > tonumber(ARGV[4]) then return -1 end
redis.call('SET', KEYS[1], turn + interval, 'PX', turn + interval - now)
return wait`;

const inWords = (seconds: number): string => {
  const [size, unit] =
    seconds > 5400 ? [3600, 'hour'] : seconds > 90 ? [60, 'minute'] : [1, 'second'];
  const count = Math.ceil(seconds / size);
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
};

const perWindow = (seconds: number): string =>
  ({ 60: 'a minute', 3600: 'an hour', 86400: 'a day' })[seconds] ?? `every ${inWords(seconds)}`;

/** Keeps addresses and watched videos out of the database. */
const hash = (value: string): string =>
  crypto
    .createHmac('sha256', process.env.VIEWTUBE_GENERATED_LIMITS_SECRET)
    .update(value)
    .digest('base64url')
    .slice(0, 22);

@Injectable()
export class LimitsService implements OnModuleDestroy {
  /** One of `LIMIT_LEVELS`, set by `AdminService`. */
  level = DEFAULT_LIMIT_LEVEL;

  private readonly logger = new Logger('Limits');
  private readonly redis: Redis;

  constructor(configService: ConfigService) {
    this.redis = new Redis({
      host: configService.get('VIEWTUBE_REDIS_HOST'),
      port: configService.get<number>('VIEWTUBE_REDIS_PORT'),
      password: configService.get('VIEWTUBE_REDIS_PASSWORD'),
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false
    });
    this.redis.on('error', error => this.logger.warn(`Limits are not enforced: ${error.message}`));
  }

  /** Throws a `LimitReachedException` once the visitor has used up the limit. */
  async take(
    kind: LimitKind,
    visitor: Visitor,
    { item, amount = 1 }: { item?: string; amount?: number } = {}
  ): Promise<void> {
    const windows = this.windowsFor(kind, visitor);
    if (!windows.length) return;

    const [full, seconds] = await this.takeFrom(windows, kind, visitor, item, amount);
    if (!full) return;

    throw new LimitReachedException(
      this.explain(kind, windows[full - 1], seconds),
      Math.max(seconds, 1)
    );
  }

  /** Returns whether the visitor has used up the limit. */
  async addStreamedBytes(visitor: Visitor, bytes: number): Promise<boolean> {
    const windows = this.windowsFor('streamedBytes', visitor);
    if (!windows.length) return false;

    const transaction = this.redis.multi();
    for (const { seconds } of windows) {
      const key = this.keyFor('streamedBytes', visitor, seconds);
      transaction.set(key, 0, 'EX', seconds, 'NX').incrby(key, bytes);
    }

    const results = await transaction.exec().catch(() => null);
    return Boolean(
      results && windows.some(({ max }, index) => (results[index * 2 + 1][1] as number) > max)
    );
  }

  /**
   * Spreads what the whole server does over time: `burst` at once, then one every `interval`
   * milliseconds. Throws if this turn would come after `longestWait`.
   */
  async waitForTurn(
    name: string,
    { interval, burst, longestWait }: { interval: number; burst: number; longestWait: number }
  ): Promise<void> {
    const wait = await this.redis
      .eval(TAKE_TURN, 1, `limits:turn:${name}`, Date.now(), interval, burst, longestWait)
      .catch(() => 0);

    if (wait === -1) {
      throw new ServiceUnavailableException('This server is busy. Try again in a minute.');
    }
    await sleep(wait as number);
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  private windowsFor(kind: LimitKind, { hasAccount }: Visitor): Array<LimitWindow> {
    if (kind === 'passwordChecks') return PASSWORD_CHECKS;
    if (!this.level) return [];

    return VISITOR_LIMITS[kind][hasAccount ? 'account' : 'guest'].map(({ max, seconds }) => ({
      max: max * this.level,
      seconds
    }));
  }

  private keyFor(kind: LimitKind, visitor: Visitor, suffix: string | number): string {
    return `limits:${kind}:${hash(visitor.id)}:${suffix}`;
  }

  private async takeFrom(
    windows: Array<LimitWindow>,
    kind: LimitKind,
    visitor: Visitor,
    item: string | undefined,
    amount: number
  ): Promise<[full: number, seconds: number]> {
    try {
      const itemKey = item && this.keyFor(kind, visitor, hash(item));
      if (itemKey && (await this.redis.exists(itemKey))) return [0, 0];

      const result = (await this.redis.eval(
        TAKE,
        windows.length,
        ...windows.map(({ seconds }) => this.keyFor(kind, visitor, seconds)),
        amount,
        ...windows.flatMap(({ max, seconds }) => [max, seconds])
      )) as [number, number];

      if (itemKey && !result[0]) await this.redis.set(itemKey, 1, 'EX', ITEM_SECONDS);
      return result;
    } catch (error) {
      this.logger.debug(`Could not count a request: ${error}`);
      return [0, 0];
    }
  }

  private explain(kind: LimitKind, { max, seconds }: LimitWindow, wait: number): string {
    const limit = `${max.toLocaleString('en-US')} ${COUNTED_THINGS[kind]} ${perWindow(seconds)}`;
    return `This server allows ${limit}. Try again in ${inWords(Math.max(wait, 1))}.`;
  }
}
