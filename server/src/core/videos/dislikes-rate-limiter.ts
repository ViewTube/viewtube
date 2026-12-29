import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

// https://www.returnyoutubedislike.com/docs/usage-rights
const REQUESTS_PER_MINUTE = 100;
const REQUESTS_PER_DAY = 10_000;

const KEY_PREFIX = 'returnyoutubedislike';

@Injectable()
export class DislikesRateLimiter implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(configService: ConfigService) {
    this.redis = new Redis({
      host: configService.get('VIEWTUBE_REDIS_HOST'),
      port: configService.get<number>('VIEWTUBE_REDIS_PORT'),
      password: configService.get('VIEWTUBE_REDIS_PASSWORD'),
      maxRetriesPerRequest: 1
    });
  }

  async tryAcquire(): Promise<boolean> {
    if (await this.redis.exists(`${KEY_PREFIX}:blocked`)) return false;
    if ((await this.countRequest('minute', 60)) > REQUESTS_PER_MINUTE) return false;
    return (await this.countRequest('day', 86400)) <= REQUESTS_PER_DAY;
  }

  async block(seconds: number): Promise<void> {
    await this.redis.set(`${KEY_PREFIX}:blocked`, 1, 'EX', seconds);
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  private async countRequest(window: string, seconds: number): Promise<number> {
    const key = `${KEY_PREFIX}:${window}`;
    const [, [, count]] = await this.redis
      .multi()
      .set(key, 0, 'EX', seconds, 'NX')
      .incr(key)
      .exec();
    return count as number;
  }
}
