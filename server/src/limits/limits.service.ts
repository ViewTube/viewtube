import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_LIMIT_LEVEL, type LimitWindow } from '@viewtube/shared';
import Redis from 'ioredis';
import { setTimeout as sleep } from 'node:timers/promises';
import { itemKey, windowKey } from './limit-keys';
import { ITEM_SECONDS, LimitKind, windowsFor } from './limit-kinds';
import { limitMessage } from './limit-message';
import { LimitReachedException } from './limit-reached.exception';
import { defineLimitScripts } from './limit-scripts';
import { Visitor } from './visitor';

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
    defineLimitScripts(this.redis);
  }

  /** Throws a `LimitReachedException` once the visitor has used up the limit. */
  async take(
    kind: LimitKind,
    visitor: Visitor,
    { item, amount = 1 }: { item?: string; amount?: number } = {}
  ): Promise<void> {
    const windows = windowsFor(kind, visitor, this.level);
    if (!windows.length) return;

    const [full, seconds] = await this.takeFrom(windows, kind, visitor, item, amount);
    if (!full) return;

    throw new LimitReachedException(
      limitMessage(kind, windows[full - 1], seconds),
      Math.max(seconds, 1)
    );
  }

  /** Returns whether the visitor has used up the limit. */
  async addStreamedBytes(visitor: Visitor, bytes: number): Promise<boolean> {
    const windows = windowsFor('streamedBytes', visitor, this.level);
    if (!windows.length) return false;

    const transaction = this.redis.multi();
    for (const { seconds } of windows) {
      const key = windowKey('streamedBytes', visitor, seconds);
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
      .takeTurn(`limits:turn:${name}`, Date.now(), interval, burst, longestWait)
      .catch(() => 0);

    if (wait === -1) {
      throw new ServiceUnavailableException('This server is busy. Try again in a minute.');
    }
    await sleep(wait);
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  private async takeFrom(
    windows: Array<LimitWindow>,
    kind: LimitKind,
    visitor: Visitor,
    item: string | undefined,
    amount: number
  ): Promise<[full: number, seconds: number]> {
    try {
      const countedItem = item && itemKey(kind, visitor, item);
      if (countedItem && (await this.redis.exists(countedItem))) return [0, 0];

      const result = await this.redis.takeLimit(
        windows.length,
        ...windows.map(({ seconds }) => windowKey(kind, visitor, seconds)),
        amount,
        ...windows.flatMap(({ max, seconds }) => [max, seconds])
      );

      if (countedItem && !result[0]) await this.redis.set(countedItem, 1, 'EX', ITEM_SECONDS);
      return result;
    } catch (error) {
      this.logger.debug(`Could not count a request: ${error}`);
      return [0, 0];
    }
  }
}
