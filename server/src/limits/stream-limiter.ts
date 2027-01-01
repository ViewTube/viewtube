import { Injectable } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { Readable, Transform, pipeline } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { LimitReachedException } from './limit-reached.exception';
import { LimitsService } from './limits.service';
import { Visitor } from './visitor';

const STREAMS_PER_LEVEL = 10;

/** The player survives waiting this long, but not being refused for this long. */
const LONGEST_WAIT = 8000;

/** 2 Mbit/s, which plays 480p */
const SLOWED_BYTES_PER_MS = 250;

const COUNT_EVERY_BYTES = 1_000_000;

interface Stream {
  start: () => void;
}

interface Viewer {
  open: Set<Stream>;
  waiting: Set<Stream>;
  slowed: boolean;
  nextChunkAt: number;
}

/** Limits how many streams a visitor has at once, and slows them all down over the data limit. */
@Injectable()
export class StreamLimiter {
  private readonly viewers = new Map<string, Viewer>();

  constructor(private limitsService: LimitsService) {}

  /** Waits for a free stream. It is free again when the reply closes. */
  async open(visitor: Visitor, { raw: response }: FastifyReply): Promise<void> {
    if (!this.limitsService.level || response.destroyed) return;

    const viewer = this.viewerFor(visitor);

    await new Promise<void>((resolve, reject) => {
      const refusal = setTimeout(() => {
        this.close(visitor, stream);
        reject(new LimitReachedException('Too many video requests at once.', 1));
      }, LONGEST_WAIT);

      const stream: Stream = {
        start: () => {
          clearTimeout(refusal);
          resolve();
        }
      };

      viewer.waiting.add(stream);
      response.once('close', () => this.close(visitor, stream));
      this.startWaiting(viewer);
    });
  }

  limit(visitor: Visitor, body: Readable): Readable {
    const viewer = this.viewers.get(visitor.id);
    if (!viewer) return body;

    let uncounted = 0;
    let counted = false;

    const count = async () => {
      const bytes = uncounted;
      uncounted = 0;
      counted = true;
      viewer.slowed = await this.limitsService.addStreamedBytes(visitor, bytes);
    };

    const meter = new Transform({
      transform: async (chunk: Buffer, _encoding, done) => {
        uncounted += chunk.length;
        if (!counted || uncounted >= COUNT_EVERY_BYTES) await count();
        if (viewer.slowed) await this.waitForChunk(viewer, chunk.length);
        done(null, chunk);
      }
    });

    pipeline(body, meter, () => void count());
    return meter;
  }

  private viewerFor({ id }: Visitor): Viewer {
    const viewer = this.viewers.get(id) ?? {
      open: new Set(),
      waiting: new Set(),
      slowed: false,
      nextChunkAt: 0
    };
    this.viewers.set(id, viewer);
    return viewer;
  }

  private startWaiting({ open, waiting }: Viewer): void {
    for (const stream of waiting) {
      if (open.size >= STREAMS_PER_LEVEL * this.limitsService.level) return;
      waiting.delete(stream);
      open.add(stream);
      stream.start();
    }
  }

  private close({ id }: Visitor, stream: Stream): void {
    const viewer = this.viewers.get(id);
    if (!viewer) return;

    viewer.open.delete(stream);
    viewer.waiting.delete(stream);
    this.startWaiting(viewer);
    if (!viewer.open.size && !viewer.waiting.size) this.viewers.delete(id);
  }

  private async waitForChunk(viewer: Viewer, bytes: number): Promise<void> {
    const now = Date.now();
    const sendAt = Math.max(now, viewer.nextChunkAt);
    viewer.nextChunkAt = sendAt + bytes / SLOWED_BYTES_PER_MS;
    await sleep(sendAt - now);
  }
}
