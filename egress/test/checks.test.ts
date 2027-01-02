import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BenchmarkResult } from '../src/benchmark.ts';
import { Checks } from '../src/checks.ts';
import type { Exit } from '../src/pool.ts';
import { pass, poolOf } from './helpers.ts';

type Line = { event: string; level?: string } & Record<string, unknown>;

const MINUTE = 60_000;
const OK: BenchmarkResult = { outcome: 'ok', mbps: 20, refused: 0, opens: 5 };
const FAILED: BenchmarkResult = { outcome: 'error', refused: 0, opens: 1 };

const setup = (
  benchmark: (exit: Exit) => Promise<BenchmarkResult> = async () => OK,
  { servers = 8, checksPerHour = 20 } = {}
) => {
  const pool = poolOf(servers);
  const clock = { now: Date.UTC(2027, 0, 1) };
  const lines: Line[] = [];
  const benchmarked: string[] = [];
  const allSlow: string[] = [];
  const state = { tunnelUp: true, saves: 0 };
  const checks = new Checks({
    pool,
    log: (event, fields, level) => lines.push({ event, level, ...fields }),
    checksPerHour,
    tunnelUp: () => state.tunnelUp,
    benchmark: exit => {
      benchmarked.push(exit.id);
      return benchmark(exit);
    },
    onAllSlow: async exit => void allSlow.push(exit.id),
    onChecked: () => void state.saves++,
    now: () => clock.now
  });
  return { pool, clock, lines, benchmarked, allSlow, state, checks };
};

test('a check benchmarks the next exit, applies the result and saves the pool', async () => {
  const { pool, lines, benchmarked, state, checks } = setup();
  await checks.next();
  assert.equal(benchmarked.length, 1);
  assert.equal(pool.exits.get(benchmarked[0])?.state, 'active');
  assert.equal(state.saves, 1);
  assert.deepEqual(lines.at(-1), {
    event: 'exit.check',
    level: undefined,
    exit: benchmarked[0],
    reason: 'new',
    latencyMs: undefined,
    outcome: 'ok',
    openMs: undefined,
    mbps: 20,
    inUseMbps: undefined,
    video: undefined,
    reachedSeconds: undefined,
    refused: 0,
    opens: 5,
    detail: undefined
  });
});

test('only one benchmark runs at a time, and the next waits ten seconds', async () => {
  let release = () => {};
  const { clock, benchmarked, checks } = setup(
    () => new Promise(resolve => (release = () => resolve(OK)))
  );
  const first = checks.next();
  await checks.next();
  assert.equal(benchmarked.length, 1);
  release();
  await first;

  clock.now += 9000;
  await checks.next();
  assert.equal(benchmarked.length, 1);
  clock.now += 1000;
  const second = checks.next();
  release();
  await second;
  assert.equal(benchmarked.length, 2);
});

test('nothing is benchmarked while the tunnel is down', async () => {
  const { state, benchmarked, checks } = setup();
  state.tunnelUp = false;
  await checks.next();
  assert.equal(benchmarked.length, 0);
});

test('the hourly limit holds back new exits, but not reported ones', async () => {
  const { pool, clock, benchmarked, checks } = setup(async () => FAILED, { checksPerHour: 2 });
  const active = pass(pool, clock.now);
  for (let round = 0; round < 3; round++) {
    clock.now += MINUTE;
    await checks.next();
  }
  assert.equal(benchmarked.length, 2);

  pool.report(active, 'failed', clock.now);
  clock.now += MINUTE;
  await checks.next();
  assert.deepEqual(benchmarked.at(-1), active.id);

  clock.now += 60 * MINUTE;
  await checks.next();
  assert.equal(benchmarked.length, 4);
});

test('five errors in a row pause the checks for ten minutes', async () => {
  const { clock, lines, benchmarked, checks } = setup(async () => FAILED);
  for (let round = 0; round < 6; round++) {
    clock.now += MINUTE;
    await checks.next();
  }
  assert.equal(benchmarked.length, 5);
  const paused = lines.find(line => line.event === 'pool.checks-paused');
  assert.equal(paused?.level, 'warn');

  clock.now += 10 * MINUTE;
  await checks.next();
  assert.equal(benchmarked.length, 6);
});

test('a benchmark that throws benches the exit', async () => {
  const { pool, lines, benchmarked, state, checks } = setup(async () => {
    throw new Error('boom');
  });
  await checks.next();
  assert.equal(pool.exits.get(benchmarked[0])?.state, 'benched');
  assert.equal(state.saves, 0);
  assert.equal(lines.at(-1)?.level, 'error');
  assert.equal(lines.at(-1)?.detail, 'boom');
});

test('when most exits in use are slow, the caller is told and none is benched', async () => {
  const { pool, clock, allSlow, checks } = setup(async () => ({ ...OK, outcome: 'slow' }));
  const active = [pass(pool, clock.now), pass(pool, clock.now)];
  for (const exit of active) pool.report(exit, 'slow', clock.now);
  await checks.next();
  assert.equal(allSlow.length, 1);
  assert.equal(pool.inState('benched').length, 0);
});
