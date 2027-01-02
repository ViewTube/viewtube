import type { BenchmarkResult } from './benchmark.ts';
import { errorText, type Log } from './log.ts';
import type { Exit, Pool } from './pool.ts';

const HOUR_MS = 3_600_000;
const GAP_MS = 10_000;
const ERRORS_BEFORE_PAUSE = 5;
const PAUSE_AFTER_ERRORS_MS = 10 * 60_000;

type Options = {
  pool: Pool;
  log: Log;
  checksPerHour: number;
  tunnelUp: () => boolean;
  benchmark: (exit: Exit) => Promise<BenchmarkResult>;
  /** Most exits in use were slow, so it is the tunnel or the machine. */
  onAllSlow: (exit: Exit) => Promise<void>;
  onChecked: () => void;
  now?: () => number;
};

/** One benchmark at a time, paced, because each may cost an exit some of its standing. */
export class Checks {
  private running = false;
  private lastAt = 0;
  private errorsInARow = 0;
  private pausedUntil = 0;
  private times: number[] = [];
  private options: Options;
  private now: () => number;

  constructor(options: Options) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  /** Benchmarks the exit the pool wants checked next, unless the pacing says to wait. */
  async next(): Promise<void> {
    const { pool, log } = this.options;
    const now = this.now();
    if (this.running || !this.options.tunnelUp()) return;
    if (now < this.pausedUntil || now - this.lastAt < GAP_MS) return;
    while (this.times.length && this.times[0] < now - HOUR_MS) this.times.shift();
    const next = pool.nextCheck();
    if (!next) return;
    if (this.times.length >= this.options.checksPerHour && next.reason !== 'report') return;

    this.running = true;
    this.times.push(now);
    const { exit, reason } = next;
    let applied = false;
    try {
      const result = await this.options.benchmark(exit);
      log('exit.check', {
        exit: exit.id,
        reason,
        latencyMs: exit.latencyMs,
        outcome: result.outcome,
        openMs: result.openMs,
        mbps: result.mbps,
        inUseMbps: exit.inUse.mbps(),
        video: result.video,
        reachedSeconds: result.reachedSeconds,
        refused: result.refused,
        opens: result.opens,
        detail: result.detail
      });

      this.errorsInARow = result.outcome === 'error' ? this.errorsInARow + 1 : 0;
      if (this.errorsInARow >= ERRORS_BEFORE_PAUSE) {
        // So many errors in a row point at the tunnel or the machine rather than at the exits.
        this.errorsInARow = 0;
        this.pausedUntil = this.now() + PAUSE_AFTER_ERRORS_MS;
        log('pool.checks-paused', { until: new Date(this.pausedUntil).toISOString() }, 'warn');
      }

      applied = true;
      if (pool.applyCheck(exit, result.outcome, result.mbps, this.now()) === 'all-slow')
        await this.options.onAllSlow(exit);
      pool.rebalance(this.now());
      this.options.onChecked();
    } catch (error) {
      log(
        'exit.check',
        { exit: exit.id, reason, outcome: 'error', detail: errorText(error) },
        'error'
      );
      if (!applied) pool.applyCheck(exit, 'error', undefined, this.now());
    } finally {
      this.lastAt = this.now();
      this.running = false;
    }
  }
}
