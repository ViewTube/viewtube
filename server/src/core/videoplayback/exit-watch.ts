import { Injectable } from '@nestjs/common';
import { reportExit, type ReportKind } from 'server/common/playback/egress.client';
import { logEvent } from 'server/common/playback/events';
import { PlaybackStore } from 'server/common/playback/playback.store';

/** Below this an exit cannot keep up with 1080p. The egress uses the same number for its checks. */
const MIN_MBPS = 2;
const SLOW_SAMPLES_IN_A_ROW = 3;
/**
 * On a slow exit the player soon asks for a lower quality and its responses get small, so a sample
 * is as many responses as it takes to get this much.
 */
const SAMPLE_BYTES = 512 * 1024;
/** Smaller responses say more about the distance to the exit than about its speed. */
const MIN_RESPONSE_BYTES = 64 * 1024;
/** A video that fails everywhere must not take exit after exit out of the pool. */
const MAX_MOVES = 2;

export type Playback = { trace: string; videoId: string; exit: string };

/**
 * Notices exits that go bad while videos play on them, and moves those videos. The player is not
 * asked: on a public server anyone could fake its report and get exits taken out.
 */
@Injectable()
export class ExitWatch {
  constructor(private readonly playbackStore: PlaybackStore) {}

  /** Returns whether the playback may be moved: its next requests then get the reload. */
  async failed(playback: Playback, error: string): Promise<boolean> {
    await this.suspect(playback, 'failed', { error });
    return this.move(playback);
  }

  /** Counts only time spent waiting for the exit, so a slow viewer is not a slow exit. */
  async measured(playback: Playback, bytes: number, milliseconds: number): Promise<void> {
    if (bytes < MIN_RESPONSE_BYTES || milliseconds <= 0) return;

    const sample = await this.playbackStore.addToSpeedSample(
      playback.exit,
      bytes,
      milliseconds,
      SAMPLE_BYTES,
      MIN_MBPS
    );
    if (!sample || sample.slowInARow < SLOW_SAMPLES_IN_A_ROW) return;

    await this.playbackStore.forgetSpeed(playback.exit);
    await this.suspect(playback, 'slow', { mbps: Math.round(sample.mbps * 10) / 10 });
    await this.move(playback);
  }

  private async suspect(
    { trace, videoId, exit }: Playback,
    kind: Extract<ReportKind, 'failed' | 'slow'>,
    details: { mbps?: number; error?: string }
  ): Promise<void> {
    logEvent('exit.suspect', { trace, videoId, exit, kind, ...details }, 'warn');
    reportExit(exit, kind, videoId, trace);
    await this.playbackStore.suspectExit(exit);
  }

  private async move({ trace, videoId, exit }: Playback): Promise<boolean> {
    const moves = await this.playbackStore.moveTrace(trace, videoId, MAX_MOVES);
    if (moves > 0) logEvent('video.move', { trace, videoId, exit, moves });
    if (moves === 0) logEvent('video.move-refused', { trace, videoId, exit }, 'warn');
    return moves !== 0;
  }
}
