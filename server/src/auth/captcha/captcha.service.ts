import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createChallenge, verifySolution } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/scrypt';
import { randomInt } from 'crypto';
import Redis from 'ioredis';
import { CaptchaDto } from './dto/captcha.dto';

const EXPIRY_SECONDS = 300;

// Each attempt is one scrypt hash with N = COST and r = BLOCK_SIZE, which needs 4 MiB of memory.
const COST = 4096;
const BLOCK_SIZE = 8;
const MIN_ATTEMPTS = 400;
const MAX_ATTEMPTS = 800;

@Injectable()
export class CaptchaService implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(configService: ConfigService) {
    this.redis = new Redis({
      host: configService.get('VIEWTUBE_REDIS_HOST'),
      port: configService.get<number>('VIEWTUBE_REDIS_PORT'),
      password: configService.get('VIEWTUBE_REDIS_PASSWORD'),
      maxRetriesPerRequest: 1
    });
  }

  async getCaptcha(): Promise<CaptchaDto> {
    const challenge = await createChallenge({
      algorithm: 'SCRYPT',
      cost: COST,
      memoryCost: BLOCK_SIZE,
      counter: randomInt(MIN_ATTEMPTS, MAX_ATTEMPTS),
      expiresAt: new Date(Date.now() + EXPIRY_SECONDS * 1000),
      deriveKey,
      hmacSignatureSecret: process.env.VIEWTUBE_GENERATED_CAPTCHA_SECRET
    });

    return challenge as CaptchaDto;
  }

  /** Every captcha can only be redeemed once. */
  async redeemCaptcha(payload: string): Promise<boolean> {
    const nonce = await this.verifyPayload(payload);
    if (!nonce) return false;

    return (await this.redis.set(`captcha:${nonce}`, 1, 'EX', EXPIRY_SECONDS, 'NX')) === 'OK';
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  private async verifyPayload(payload: string): Promise<string | null> {
    try {
      const { challenge, solution } = JSON.parse(atob(payload));
      const { verified } = await verifySolution({
        challenge,
        solution,
        deriveKey,
        hmacSignatureSecret: process.env.VIEWTUBE_GENERATED_CAPTCHA_SECRET
      });
      return verified ? challenge.parameters.nonce : null;
    } catch {
      return null;
    }
  }
}
