import type { ExitInfo } from './exits.ts';

const HOUR_MS = 3600000;
const FIRST_BENCH_MS = 2 * HOUR_MS;
const LONGEST_BENCH_MS = 48 * HOUR_MS;
const SPARE_VALID_MS = 12 * HOUR_MS;
const TRACE_KEPT_MS = 6 * HOUR_MS;
const RESIZE_EVERY_MS = 5 * 60000;
const ALL_SLOW_WINDOW_MS = 10 * 60000;
const SPEED_WINDOW_SECONDS = 10;
const GROW_ABOVE = 0.7;
const SHRINK_BELOW = 0.3;
const NO_PLAYBACK_TRACE = 'other';
const NEAR_CHOICES = 12;
const SWAP_MARGIN = 1.5;
/** Times `minMbps`. Above it an exit is fast enough, and a faster spare changes nothing. */
const SWAP_BELOW = 10;
const SAMPLE_BYTES = 1_000_000;
const SAMPLES_KEPT = 9;
const SAMPLES_NEEDED = 3;

/**
 * `candidate` and `spare` are not among the contract's three states. A candidate has not passed a
 * benchmark, or its bench is over, and is not listed. A spare has passed and is held ready; the
 * contract shows it as `checking`, which means the same to ViewTube: no new videos.
 */
export type ExitState = 'candidate' | 'spare' | 'active' | 'checking' | 'benched';
export type CheckReason = 'new' | 'bench-ended' | 'report';
export type CheckOutcome = 'ok' | 'login-required' | 'no-media' | 'slow' | 'error';
export const REPORT_KINDS = ['login-required', 'unplayable', 'failed', 'slow'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
type StateReason =
  | 'check'
  | 'report'
  | 'bench-ended'
  | 'resize'
  | 'faster'
  | 'slow-in-use'
  | 'all-slow'
  | 'restored';

export type Exit = ExitInfo & {
  state: ExitState;
  /** From the benchmark at first, then from the traffic the exit carries, if that is lower. */
  mbps?: number;
  /** What the benchmark measured. */
  checkedMbps?: number;
  /** Time to connect to its SOCKS5 server through the tunnel. */
  latencyMs?: number;
  checkedAt?: number;
  benchLevel: number;
  benchUntil?: number;
  /** What it was before a report set it to `checking`. */
  cameFrom?: 'active' | 'spare';
  pendingCheck?: CheckReason;
  opens: number[];
  traces: Map<string, number>;
  speed: Meter;
  inUse: InUseSpeed;
  openConnections: number;
  newConnections: number;
  openedVideos: number;
  bytes: number;
};

export const benchMs = (level: number) =>
  Math.min(FIRST_BENCH_MS * 2 ** Math.max(0, level - 1), LONGEST_BENCH_MS);

export const exitLoad = (
  opensLastHour: number,
  currentMbps: number,
  mbps: number | undefined,
  opensPerHour: number
) => Math.min(1, Math.max(opensLastHour / opensPerHour, mbps ? currentMbps / mbps : 0));

export const nextTarget = (target: number, averageLoad: number, min: number, max: number) => {
  const wanted =
    averageLoad > GROW_ABOVE ? target + 1 : averageLoad < SHRINK_BELOW ? target - 1 : target;
  return Math.max(min, Math.min(max, wanted));
};

/** Mbit/s over the last seconds, from bytes counted as they pass. */
export class Meter {
  private buckets = new Map<number, number>();

  add(bytes: number, now: number) {
    const second = Math.floor(now / 1000);
    this.buckets.set(second, (this.buckets.get(second) ?? 0) + bytes);
    if (this.buckets.size > SPEED_WINDOW_SECONDS * 2) this.trim(second);
  }

  mbps(now: number) {
    const second = Math.floor(now / 1000);
    this.trim(second);
    let bytes = 0;
    for (const value of this.buckets.values()) bytes += value;
    return (bytes * 8) / SPEED_WINDOW_SECONDS / 1e6;
  }

  private trim(second: number) {
    for (const key of this.buckets.keys())
      if (key <= second - SPEED_WINDOW_SECONDS) this.buckets.delete(key);
  }
}

/**
 * How fast an exit delivers, from the traffic it carries: one sample per megabyte, over the time
 * the bytes took to arrive. The median of the last samples counts, once there are three.
 */
export class InUseSpeed {
  private bytes = 0;
  private ms = 0;
  private samples: number[] = [];

  /** Returns whether this completed a sample. */
  add(bytes: number, ms: number) {
    this.bytes += bytes;
    this.ms += ms;
    if (this.bytes < SAMPLE_BYTES || this.ms <= 0) return false;
    this.samples.push((this.bytes * 8) / this.ms / 1000);
    if (this.samples.length > SAMPLES_KEPT) this.samples.shift();
    this.bytes = 0;
    this.ms = 0;
    return true;
  }

  mbps() {
    if (this.samples.length < SAMPLES_NEEDED) return undefined;
    const sorted = [...this.samples].sort((a, b) => a - b);
    return Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10;
  }

  reset() {
    this.bytes = 0;
    this.ms = 0;
    this.samples = [];
  }
}

type Options = {
  min: number;
  max: number;
  spares: number;
  opensPerHour: number;
  /** An active exit that delivers less than this is benched. Without it, none is. */
  minMbps?: number;
  /** Most exits in use were slow, so it is the tunnel or the machine. */
  onAllSlow?: (exit: Exit) => void;
  onState?: (exit: Exit, from: ExitState, to: ExitState, reason: StateReason) => void;
  onResize?: (change: {
    from: number;
    to: number;
    load: number;
    spares: number;
    reason: 'load-high' | 'load-low';
  }) => void;
  random?: () => number;
};

export type Saved = {
  id: string;
  state: ExitState;
  mbps?: number;
  checkedAt?: number;
  benchLevel: number;
  benchUntil?: number;
};

export const contractState = (state: ExitState) => (state === 'spare' ? 'checking' : state);

export class Pool {
  readonly exits = new Map<string, Exit>();
  target: number;
  private resizedAt = 0;
  private swappedAt = -Infinity;
  private slowSeen = new Map<string, number>();
  private options: Options;

  constructor(options: Options) {
    this.options = options;
    this.target = options.min;
  }

  setCandidates(infos: ExitInfo[]) {
    const ids = new Set(infos.map(info => info.id));
    let added = 0;
    let removed = 0;
    for (const info of infos) {
      const known = this.exits.get(info.id);
      if (known) Object.assign(known, info);
      else {
        added++;
        this.exits.set(info.id, {
          ...info,
          state: 'candidate',
          benchLevel: 0,
          opens: [],
          traces: new Map(),
          speed: new Meter(),
          inUse: new InUseSpeed(),
          openConnections: 0,
          newConnections: 0,
          openedVideos: 0,
          bytes: 0
        });
      }
    }
    for (const [id, exit] of this.exits) {
      // One that still carries connections stays until a later refresh.
      if (!ids.has(id) && !exit.openConnections) {
        this.exits.delete(id);
        removed++;
      }
    }
    return { added, removed };
  }

  restore(saved: Saved[], now: number) {
    for (const item of saved) {
      const exit = this.exits.get(item.id);
      if (!exit) continue;
      exit.mbps = item.mbps;
      exit.checkedMbps = item.mbps;
      exit.checkedAt = item.checkedAt;
      exit.benchLevel = item.benchLevel;
      if (item.state === 'benched' && item.benchUntil && item.benchUntil > now) {
        exit.benchUntil = item.benchUntil;
        this.move(exit, 'benched', 'restored');
      } else if (
        (item.state === 'active' || item.state === 'spare') &&
        item.checkedAt !== undefined &&
        now - item.checkedAt < SPARE_VALID_MS
      )
        this.move(exit, 'spare', 'restored');
    }
  }

  save(): Saved[] {
    return [...this.exits.values()]
      .filter(exit => exit.state !== 'candidate' || exit.benchLevel)
      .map(({ id, state, mbps, checkedAt, benchLevel, benchUntil }) => ({
        id,
        state,
        mbps,
        checkedAt,
        benchLevel,
        benchUntil
      }));
  }

  listed() {
    return [...this.exits.values()].filter(exit => exit.state !== 'candidate');
  }

  inState(state: ExitState) {
    return [...this.exits.values()].filter(exit => exit.state === state);
  }

  /**
   * A trace not seen on this exit before is an opened video. ViewTube sends `other` for requests
   * that belong to no playback.
   */
  noteConnection(exit: Exit, trace: string, now: number) {
    exit.newConnections++;
    exit.openConnections++;
    if (trace === NO_PLAYBACK_TRACE) return;
    if (!exit.traces.has(trace)) {
      exit.opens.push(now);
      exit.openedVideos++;
    }
    exit.traces.set(trace, now);
  }

  noteBytes(exit: Exit, bytes: number, now: number) {
    exit.bytes += bytes;
    exit.speed.add(bytes, now);
  }

  /** The servers' latencies by SOCKS5 name; both exits of a server share one. */
  setLatencies(latencies: Map<string, number | undefined>) {
    for (const exit of this.exits.values())
      if (latencies.has(exit.socksName)) exit.latencyMs = latencies.get(exit.socksName);
  }

  /**
   * Bytes an exit delivered and the time they took, without the time the viewer's side was not
   * reading. An active exit that turns out too slow is benched at once, without a benchmark.
   */
  noteDelivery(exit: Exit, bytes: number, ms: number, now: number) {
    if (!exit.inUse.add(bytes, ms)) return;
    const mbps = exit.inUse.mbps();
    if (mbps === undefined) return;
    // Traffic can show that an exit is slower than its benchmark, not that it is faster: when this
    // process is busy, bytes pile up in the kernel and then arrive all at once.
    exit.mbps = Math.min(mbps, exit.checkedMbps ?? mbps);
    if (exit.state !== 'active' || mbps >= (this.options.minMbps ?? 0)) return;
    this.slowSeen.set(exit.id, now);
    exit.inUse.reset();
    if (this.mostAreSlow(now)) return void this.options.onAllSlow?.(exit);
    this.bench(exit, now, 'slow-in-use');
  }

  opensLastHour(exit: Exit, now: number) {
    while (exit.opens.length && exit.opens[0] < now - HOUR_MS) exit.opens.shift();
    return exit.opens.length;
  }

  load(exit: Exit, now: number) {
    return exitLoad(
      this.opensLastHour(exit, now),
      exit.speed.mbps(now),
      exit.mbps,
      this.options.opensPerHour
    );
  }

  averageLoad(now: number) {
    const active = this.inState('active');
    if (!active.length) return 0;
    return active.reduce((sum, exit) => sum + this.load(exit, now), 0) / active.length;
  }

  /** Returns whether a benchmark should follow. `unplayable` is about the video, not the exit. */
  report(exit: Exit, kind: ReportKind, now: number) {
    if (kind === 'unplayable') return false;
    if (kind === 'slow') this.slowSeen.set(exit.id, now);
    if (exit.state !== 'active' && exit.state !== 'spare') return false;
    exit.cameFrom = exit.state;
    exit.pendingCheck = 'report';
    this.move(exit, 'checking', 'report');
    return true;
  }

  /** The next exit to benchmark, or nothing if the pool has what it needs. */
  nextCheck(): { exit: Exit; reason: CheckReason } | undefined {
    const reported = this.inState('checking').find(exit => exit.pendingCheck);
    if (reported) return { exit: reported, reason: 'report' };

    const checking = this.inState('checking').length;
    const have = this.inState('active').length + this.inState('spare').length + checking;
    if (have >= this.target + this.options.spares) return undefined;

    const from = this.nearChoices();
    if (!from.length) return undefined;
    const exit = from[Math.floor((this.options.random ?? Math.random)() * from.length)];
    return { exit, reason: exit.benchLevel ? 'bench-ended' : 'new' };
  }

  /**
   * The nearest candidates that were not benched before. While all exits held are in one country,
   * only those of other countries, because ViewTube tries a video that is blocked in one country
   * in another.
   */
  private nearChoices() {
    const candidates = this.inState('candidate');
    const fresh = candidates.filter(exit => !exit.benchLevel);
    let from = fresh.length ? fresh : candidates;

    const held = new Set(
      this.listed()
        .filter(exit => exit.state !== 'benched')
        .map(exit => exit.country)
    );
    if (held.size === 1) {
      const abroad = from.filter(exit => !held.has(exit.country));
      if (abroad.length) from = abroad;
    }

    const measured = from.filter(exit => exit.latencyMs !== undefined);
    if (!measured.length) return from;
    return measured
      .sort((a, b) => (a.latencyMs as number) - (b.latencyMs as number))
      .slice(0, NEAR_CHOICES);
  }

  /**
   * Returns `all-slow` when most exits in use were slow within the last minutes: then it is the
   * tunnel or the machine, and no exit is benched for it.
   */
  applyCheck(exit: Exit, outcome: CheckOutcome, mbps: number | undefined, now: number) {
    const cameFrom = exit.cameFrom;
    exit.pendingCheck = undefined;
    exit.cameFrom = undefined;
    exit.checkedAt = now;

    if (outcome === 'ok') {
      exit.mbps = mbps;
      exit.checkedMbps = mbps;
      exit.benchLevel = 0;
      exit.benchUntil = undefined;
      this.move(exit, cameFrom === 'active' ? 'active' : 'spare', 'check');
      return 'ok';
    }

    if (outcome === 'slow') {
      this.slowSeen.set(exit.id, now);
      if (cameFrom && this.mostAreSlow(now)) {
        this.move(exit, cameFrom, 'all-slow');
        return 'all-slow';
      }
    }

    this.bench(exit, now, 'check');
    return 'benched';
  }

  private bench(exit: Exit, now: number, reason: StateReason) {
    exit.benchLevel++;
    exit.benchUntil = now + benchMs(exit.benchLevel);
    this.move(exit, 'benched', reason);
  }

  private mostAreSlow(now: number) {
    const inUse = [...this.inState('active'), ...this.inState('checking')];
    const slow = inUse.filter(
      exit => (this.slowSeen.get(exit.id) ?? -Infinity) > now - ALL_SLOW_WINDOW_MS
    );
    return slow.length >= Math.max(2, Math.ceil(inUse.length / 2));
  }

  /** Ends benches, follows the load, and fills or thins the active exits. */
  rebalance(now: number) {
    for (const exit of this.exits.values()) {
      if (exit.state === 'benched' && (exit.benchUntil ?? 0) <= now)
        this.move(exit, 'candidate', 'bench-ended');
      if (
        exit.state === 'spare' &&
        now - (exit.checkedAt ?? 0) > SPARE_VALID_MS &&
        !exit.openConnections
      )
        this.move(exit, 'candidate', 'resize');
      for (const [trace, seen] of exit.traces)
        if (seen < now - TRACE_KEPT_MS) exit.traces.delete(trace);
    }

    if (now - this.resizedAt >= RESIZE_EVERY_MS) {
      this.resizedAt = now;
      const load = this.averageLoad(now);
      const to = nextTarget(this.target, load, this.options.min, this.options.max);
      if (to !== this.target) {
        this.options.onResize?.({
          from: this.target,
          to,
          load: Math.round(load * 100) / 100,
          spares: this.inState('spare').length,
          reason: to > this.target ? 'load-high' : 'load-low'
        });
        this.target = to;
      }
    }

    const active = this.inState('active');
    const spares = this.inState('spare').sort((a, b) => (b.mbps ?? 0) - (a.mbps ?? 0));
    for (const exit of spares.slice(0, Math.max(0, this.target - active.length)))
      this.move(exit, 'active', 'resize');
    const surplus = active.length - this.target;
    if (surplus > 0) {
      const slowest = active.sort((a, b) => (a.mbps ?? 0) - (b.mbps ?? 0)).slice(0, surplus);
      for (const exit of slowest) this.move(exit, 'spare', 'resize');
    }
    this.swapInFasterSpare(now);
  }

  /**
   * Only for an active exit that is slow enough to matter, and not more often than the pool is
   * resized: speeds measured in use move a lot from one minute to the next.
   */
  private swapInFasterSpare(now: number) {
    if (now - this.swappedAt < RESIZE_EVERY_MS) return;
    const bySpeed = (a: Exit, b: Exit) => (a.mbps ?? 0) - (b.mbps ?? 0);
    const slowest = this.inState('active').sort(bySpeed)[0];
    const fastest = this.inState('spare').sort(bySpeed).at(-1);
    if (!slowest || !fastest || this.inState('active').length < this.target) return;
    if ((slowest.mbps ?? 0) >= SWAP_BELOW * (this.options.minMbps ?? 0)) return;
    if ((fastest.mbps ?? 0) <= (slowest.mbps ?? 0) * SWAP_MARGIN) return;
    this.swappedAt = now;
    this.move(fastest, 'active', 'faster');
    this.move(slowest, 'spare', 'faster');
  }

  private move(exit: Exit, to: ExitState, reason: StateReason) {
    const from = exit.state;
    if (from === to) return;
    exit.state = to;
    this.options.onState?.(exit, from, to, reason);
  }
}
