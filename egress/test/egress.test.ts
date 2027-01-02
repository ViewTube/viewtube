import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verdict } from '../src/benchmark.ts';
import { parseWireguardConfig } from '../src/config.ts';
import { candidatesFrom, exitId, isExitId, parseUserName } from '../src/exits.ts';
import { connectMs, entryChoices, survey } from '../src/latency.ts';
import { formatLine } from '../src/log.ts';
import {
  benchMs,
  contractState,
  exitLoad,
  InUseSpeed,
  Meter,
  nextTarget,
  Pool
} from '../src/pool.ts';
import {
  encodeAddress,
  parseAuth,
  parseGreeting,
  parseRequest,
  requestReply
} from '../src/socks.ts';
import { createStats } from '../src/stats.ts';
import { pass, poolOf, relay } from './helpers.ts';

const HOUR = 3600000;

test('reads a Mullvad WireGuard config', () => {
  const parsed = parseWireguardConfig(
    [
      '[Interface]',
      'PrivateKey = abc=',
      'Address = 10.68.1.2/32,fc00:bbbb:bbbb:bb01::5:102/128',
      'DNS = 10.64.0.1',
      '[Peer]',
      'PublicKey = def=',
      'AllowedIPs = 0.0.0.0/0,::0/0',
      'Endpoint = 193.32.127.66:51820'
    ].join('\r\n')
  );
  assert.deepEqual(parsed, {
    privateKey: 'abc=',
    address: '10.68.1.2/32',
    peerPublicKey: 'def=',
    peerEndpoint: '193.32.127.66:51820'
  });
  assert.throws(() => parseWireguardConfig('[Interface]\nAddress = fc00::1/128'));
});

test('exit ids and user names', () => {
  assert.equal(exitId('es-mad-wg-101', 4), 'es-mad-101-v4');
  assert.equal(exitId('es-mad-wg-101', 6), 'es-mad-101-v6');
  assert.ok(isExitId('us-nyc-806-v6'));
  assert.ok(!isExitId('es-mad-101/4'));
  assert.ok(!isExitId('../es-mad-101-v4'));
  assert.deepEqual(parseUserName('es-mad-101-v4/k3Jd9xQ2pLmA'), {
    exit: 'es-mad-101-v4',
    trace: 'k3Jd9xQ2pLmA'
  });
  assert.equal(parseUserName('es-mad-101-v4'), undefined);
  assert.equal(parseUserName('es-mad-101-v4/'), undefined);
  assert.equal(parseUserName('es-mad-101-v4/a b'), undefined);
});

test('candidates are active servers with a SOCKS5 server, two exits each', () => {
  const relays = [
    relay('es-mad-wg-101'),
    relay('de-ber-wg-001'),
    relay('es-bcn-wg-001', { active: false }),
    relay('es-bcn-wg-002', { socks_name: undefined })
  ];
  assert.deepEqual(
    candidatesFrom(relays, ['es']).map(exit => exit.id),
    ['es-mad-101-v4', 'es-mad-101-v6']
  );
  assert.equal(candidatesFrom(relays, []).length, 4);
});

test('SOCKS5 messages are parsed once complete', () => {
  assert.equal(parseGreeting(Buffer.from([5, 2, 0])), undefined);
  assert.deepEqual(parseGreeting(Buffer.from([5, 2, 0, 2])), {
    value: { methods: [0, 2] },
    length: 4
  });
  assert.throws(() => parseGreeting(Buffer.from([4, 1, 0])));

  const auth = Buffer.from([1, 3, ...Buffer.from('a/b'), 0, 9]);
  assert.equal(parseAuth(auth.subarray(0, 5)), undefined);
  assert.deepEqual(parseAuth(auth), { value: { user: 'a/b', password: '' }, length: 6 });
  assert.equal(parseAuth(Buffer.from([1, 1, 97, 2, 112])), undefined);

  const name = Buffer.from('www.youtube.com');
  const byName = Buffer.from([5, 1, 0, 3, name.length, ...name, 1, 187]);
  assert.equal(parseRequest(byName.subarray(0, 10)), undefined);
  assert.deepEqual(parseRequest(byName)?.value, { command: 1, host: 'www.youtube.com', port: 443 });
  assert.deepEqual(parseRequest(Buffer.from([5, 1, 0, 1, 142, 250, 1, 2, 0, 80]))?.value, {
    command: 1,
    host: '142.250.1.2',
    port: 80
  });
  assert.throws(() => parseRequest(Buffer.from([5, 1, 0, 9, 0, 0, 0])));
});

test('SOCKS5 addresses are encoded by kind', () => {
  assert.deepEqual([...encodeAddress({ host: '1.2.3.4', port: 443 })], [1, 1, 2, 3, 4, 1, 187]);
  assert.deepEqual([...encodeAddress({ host: 'a.b', port: 80 })], [3, 3, 97, 46, 98, 0, 80]);
  const v6 = encodeAddress({ host: '2a00:1450::200e', port: 443 });
  assert.equal(v6.length, 19);
  assert.equal(v6[0], 4);
  assert.equal(v6.readUInt16BE(1), 0x2a00);
  assert.equal(v6.readUInt16BE(15), 0x200e);
  assert.equal(
    parseRequest(Buffer.concat([Buffer.from([5, 1, 0]), v6]))?.value.host,
    '2a00:1450:0:0:0:0:0:200e'
  );
  assert.equal(requestReply(0).length, 10);
});

test('benches start at two hours and double up to two days', () => {
  assert.equal(benchMs(1), 2 * HOUR);
  assert.equal(benchMs(2), 4 * HOUR);
  assert.equal(benchMs(5), 32 * HOUR);
  assert.equal(benchMs(6), 48 * HOUR);
  assert.equal(benchMs(20), 48 * HOUR);
});

test('load is the higher of opened videos and speed', () => {
  assert.equal(exitLoad(10, 0, 20, 40), 0.25);
  assert.equal(exitLoad(10, 15, 20, 40), 0.75);
  assert.equal(exitLoad(80, 0, 20, 40), 1);
  assert.equal(exitLoad(0, 5, undefined, 40), 0);
});

test('the pool grows above 0.7, shrinks below 0.3 and stays within its limits', () => {
  assert.equal(nextTarget(3, 0.8, 2, 4), 4);
  assert.equal(nextTarget(4, 0.8, 2, 4), 4);
  assert.equal(nextTarget(3, 0.5, 2, 4), 3);
  assert.equal(nextTarget(3, 0.1, 2, 4), 2);
  assert.equal(nextTarget(2, 0.1, 2, 4), 2);
});

test('the meter reports Mbit/s over its window', () => {
  const meter = new Meter();
  for (let second = 0; second < 10; second++) meter.add(1_250_000, 100_000 + second * 1000);
  assert.equal(meter.mbps(109_500), 10);
  assert.equal(meter.mbps(200_000), 0);
});

test('exits become active after a pass, up to the target, then spares', () => {
  const pool = poolOf(3);
  const first = pass(pool, 0);
  pass(pool, 1);
  const third = pass(pool, 2);
  assert.equal(first.state, 'active');
  assert.equal(pool.inState('active').length, 2);
  assert.equal(third.state, 'spare');
  assert.equal(contractState(third.state), 'checking');
  assert.equal(pool.nextCheck(), undefined);
});

test('a failed benchmark benches, longer each time, and a pass resets it', () => {
  const pool = poolOf(1, { min: 1, spares: 0 });
  const exit = pool.nextCheck()!.exit;
  pool.applyCheck(exit, 'login-required', undefined, 0);
  assert.equal(exit.state, 'benched');
  assert.equal(exit.benchUntil, 2 * HOUR);
  pool.rebalance(2 * HOUR - 1);
  assert.equal(exit.state, 'benched');
  pool.rebalance(2 * HOUR);
  assert.equal(exit.state, 'candidate');

  const again = pool.nextCheck()!;
  assert.equal(again.reason, 'bench-ended');
  pool.applyCheck(exit, 'no-media', undefined, 2 * HOUR);
  assert.equal(exit.benchUntil, 6 * HOUR);

  pool.rebalance(6 * HOUR);
  pool.applyCheck(exit, 'ok', 12, 6 * HOUR);
  assert.equal(exit.benchLevel, 0);
  assert.equal(exit.mbps, 12);
});

test('a report sets an exit to checking and asks for a benchmark, except for unplayable', () => {
  const pool = poolOf(3);
  const exit = pass(pool, 0);
  pass(pool, 1);
  pass(pool, 2);
  assert.equal(pool.report(exit, 'unplayable', 3), false);
  assert.equal(exit.state, 'active');
  assert.equal(pool.report(exit, 'login-required', 3), true);
  assert.equal(exit.state, 'checking');
  pool.rebalance(3);
  assert.equal(pool.inState('active').length, 2, 'the spare takes its place');
  assert.deepEqual(pool.nextCheck(), { exit, reason: 'report' });
  pool.applyCheck(exit, 'ok', 20, 5);
  assert.equal(exit.state, 'active');
  pool.rebalance(5);
  assert.equal(pool.inState('active').length, 2);
});

test('when most exits in use are slow, none is benched', () => {
  const pool = poolOf(2, { spares: 0 });
  const first = pass(pool, 0);
  const second = pass(pool, 1);
  pool.report(first, 'slow', 10);
  pool.report(second, 'slow', 11);
  assert.equal(pool.applyCheck(first, 'slow', 1, 12), 'all-slow');
  assert.equal(first.state, 'active');

  const alone = poolOf(3, { spares: 0, min: 3 });
  const exits = [pass(alone, 0), pass(alone, 1), pass(alone, 2)];
  alone.report(exits[0], 'slow', 10);
  assert.equal(alone.applyCheck(exits[0], 'slow', 1, 12), 'benched');
});

test('a trace counts as one opened video per exit, and `other` as none', () => {
  const pool = poolOf(1);
  const exit = pass(pool, 0, 20);
  pool.noteConnection(exit, 'a', 1000);
  pool.noteConnection(exit, 'a', 2000);
  pool.noteConnection(exit, 'b', 3000);
  pool.noteConnection(exit, 'other', 4000);
  assert.equal(exit.openedVideos, 2);
  assert.equal(exit.newConnections, 4);
  assert.equal(pool.opensLastHour(exit, 5000), 2);
  assert.equal(pool.load(exit, 5000), 0.05);
  assert.equal(pool.opensLastHour(exit, HOUR + 2500), 1);
});

test('the pool follows the load', () => {
  const resized: number[] = [];
  const pool = poolOf(4, { onResize: change => resized.push(change.to) });
  const exits = [pass(pool, 0), pass(pool, 1), pass(pool, 2)];
  assert.equal(exits[2].state, 'spare');
  for (const exit of exits.slice(0, 2))
    for (let video = 0; video < 35; video++) pool.noteConnection(exit, `t${video}`, 1000);
  pool.rebalance(10 * 60000);
  assert.deepEqual(resized, [3]);
  assert.equal(exits[2].state, 'active');
  pool.rebalance(2 * HOUR);
  assert.deepEqual(resized, [3, 2]);
  assert.equal(pool.inState('active').length, 2);
});

const MB = 1_000_000;

test('the nearest candidates are benchmarked first, and a second country before more of the first', () => {
  const pool = new Pool({ min: 3, max: 4, spares: 0, opensPerHour: 40, random: () => 0 });
  const servers = ['es-mad-wg-101', 'es-mad-wg-102', 'fr-par-wg-001', 'jp-tyo-wg-001'];
  pool.setCandidates(
    candidatesFrom(
      servers.map(name => relay(name)),
      []
    ).filter(e => e.family === 4)
  );
  const socks = (name: string) => relay(name).socks_name as string;
  pool.setLatencies(
    new Map([
      [socks('es-mad-wg-101'), 12],
      [socks('es-mad-wg-102'), 9],
      [socks('fr-par-wg-001'), 30],
      [socks('jp-tyo-wg-001'), 240]
    ])
  );
  assert.equal(pass(pool, 0).id, 'es-mad-102-v4');
  assert.equal(pass(pool, 1).id, 'fr-par-001-v4', 'all exits held were in one country');
  assert.equal(pass(pool, 2).id, 'es-mad-101-v4');
});

test('a server that did not answer the survey is only used when none did', () => {
  const pool = poolOf(2);
  const [first, second] = [...pool.exits.values()];
  pool.setLatencies(
    new Map([
      [first.socksName, undefined],
      [second.socksName, 80]
    ])
  );
  assert.equal(pool.nextCheck()?.exit, second);
  pool.setLatencies(new Map([[second.socksName, undefined]]));
  assert.equal(pool.nextCheck()?.exit, first);
});

test('speed in use is the median of the last megabyte samples, once there are three', () => {
  const speed = new InUseSpeed();
  assert.equal(speed.add(MB / 2, 100), false);
  assert.equal(speed.add(MB / 2, 100), true);
  speed.add(MB, 800);
  assert.equal(speed.mbps(), undefined);
  speed.add(MB, 100);
  assert.equal(speed.mbps(), 40);
});

test('an active exit that is too slow in use is benched without a benchmark', () => {
  const pool = poolOf(3, { minMbps: 2 });
  const exit = pass(pool, 0, 30);
  pass(pool, 1);
  const spare = pass(pool, 2);
  for (let sample = 0; sample < 3; sample++) pool.noteDelivery(exit, MB, 1000, 10);
  assert.equal(exit.mbps, 8, 'the speed follows the traffic');
  for (let sample = 0; sample < 9; sample++) pool.noteDelivery(exit, MB, 10, 15);
  assert.equal(exit.mbps, 30, 'but not above what the benchmark measured');

  for (let sample = 0; sample < 4; sample++) pool.noteDelivery(exit, MB, 8000, 20);
  assert.equal(exit.state, 'active', 'most samples are still fast');
  pool.noteDelivery(exit, MB, 8000, 20);
  assert.equal(exit.state, 'benched');
  assert.equal(exit.benchUntil, 20 + 2 * HOUR);
  pool.rebalance(20);
  assert.equal(spare.state, 'active');
});

test('when most exits are slow in use, none is benched', () => {
  const slow: string[] = [];
  const pool = poolOf(2, { minMbps: 2, spares: 0, onAllSlow: exit => void slow.push(exit.id) });
  const first = pass(pool, 0);
  const second = pass(pool, 1);
  pool.report(second, 'slow', 5);
  pool.applyCheck(second, 'ok', 20, 6);
  for (let sample = 0; sample < 5; sample++) pool.noteDelivery(first, MB, 8000, 10);
  assert.equal(first.state, 'active');
  assert.deepEqual(slow, [first.id]);
});

test('a spare that is clearly faster takes the place of an active exit that is slow', () => {
  const MINUTE = 60000;
  const pool = poolOf(3, { minMbps: 2 });
  const slow = pass(pool, 0, 10);
  const other = pass(pool, 1, 40);
  const spare = pass(pool, 2, 14);
  assert.equal(spare.state, 'spare', 'within the margin nothing moves');
  spare.mbps = 16;
  pool.rebalance(3);
  assert.equal(spare.state, 'active');
  assert.equal(slow.state, 'spare');
  assert.equal(other.state, 'active');

  slow.mbps = 90;
  pool.rebalance(MINUTE);
  assert.equal(slow.state, 'spare', 'not again within five minutes');
  pool.rebalance(6 * MINUTE);
  assert.equal(slow.state, 'active');

  spare.mbps = 500;
  pool.rebalance(12 * MINUTE);
  assert.equal(spare.state, 'spare', 'an active exit at ten times the minimum is fast enough');
});

test('a survey measures each name once, and a port that is closed gives nothing', async () => {
  const seen: string[] = [];
  const results = await survey(
    ['a', 'b', 'a', 'c'],
    async name => {
      seen.push(name);
      return name === 'b' ? undefined : name.charCodeAt(0);
    },
    2
  );
  assert.deepEqual(seen.sort(), ['a', 'b', 'c']);
  assert.deepEqual(
    [...results],
    [
      ['a', 97],
      ['b', undefined],
      ['c', 99]
    ]
  );
  assert.equal(await connectMs('127.0.0.1', 1, 500), undefined);
});

test('entry choices stay in the country: the same city first, then owned servers', () => {
  const current = relay('ch-zrh-wg-001', { city_name: 'Zurich' });
  const relays = [
    current,
    relay('ch-zrh-wg-002', { city_name: 'Zurich' }),
    relay('ch-gva-wg-001', { city_name: 'Geneva', owned: true }),
    relay('ch-gva-wg-002', { city_name: 'Geneva' }),
    relay('ch-zrh-wg-003', { city_name: 'Zurich', active: false }),
    relay('de-fra-wg-001', { city_name: 'Frankfurt', owned: true })
  ];
  assert.deepEqual(
    entryChoices(relays, current, 2, () => 0).map(choice => choice.hostname),
    ['ch-zrh-wg-002', 'ch-gva-wg-001']
  );
  assert.deepEqual(
    entryChoices([current, relays[5]], current, 2).map(choice => choice.hostname),
    ['de-fra-wg-001']
  );
});

test('saved state survives a restart: benches stay, active exits come back as spares', () => {
  const pool = poolOf(3);
  const good = pass(pool, 0);
  const bad = pool.nextCheck()!.exit;
  pool.applyCheck(bad, 'slow', 1, 1);
  const restored = poolOf(3);
  restored.restore(pool.save(), 1000);
  assert.equal(restored.exits.get(bad.id)?.state, 'benched');
  assert.equal(restored.exits.get(good.id)?.state, 'spare');
  restored.rebalance(1000);
  assert.equal(restored.exits.get(good.id)?.state, 'active');
});

test('the benchmark verdict', () => {
  assert.equal(verdict(2, { reachedSeconds: 30, mbps: 50 }, 2), 'login-required');
  assert.equal(verdict(1, { reachedSeconds: 30, mbps: 50 }, 2), 'ok');
  assert.equal(verdict(0, undefined, 2), 'error');
  assert.equal(verdict(0, { reachedSeconds: 0, mbps: 0 }, 2), 'no-media');
  assert.equal(verdict(0, { reachedSeconds: 12, mbps: 9 }, 2), 'slow');
  assert.equal(verdict(0, { reachedSeconds: 30, mbps: 1.5 }, 2), 'slow');
});

test('stats count what each exit carried since the line before', () => {
  const now = Date.now();
  const pool = poolOf(3);
  const exit = pass(pool, now);
  const stats = createStats(pool);

  pool.noteConnection(exit, 'trace-1', now);
  pool.noteBytes(exit, 2_500_000, now);
  const first = stats(now);
  assert.equal(first.active, 1);
  assert.equal(first.tunnelMbps, 2);
  assert.deepEqual(first.exits, [
    {
      exit: exit.id,
      state: 'active',
      openConnections: 1,
      newConnections: 1,
      openedVideos: 1,
      bytes: 2_500_000,
      mbps: 2,
      load: 0.1
    }
  ]);

  const [second] = stats(now + 60_000).exits;
  assert.equal(second.newConnections, 0);
  assert.equal(second.bytes, 0);
  assert.equal(second.openConnections, 1);
});

test('log lines start with ts, svc and event, and have a level only when given', () => {
  const now = new Date('2027-01-01T12:00:00.123Z');
  assert.equal(
    formatLine('egress', 'exit.report', { exit: 'es-mad-101-v4' }, undefined, now),
    '{"ts":"2027-01-01T12:00:00.123Z","svc":"egress","event":"exit.report","exit":"es-mad-101-v4"}'
  );
  const warning = JSON.parse(formatLine('egress', 'tunnel.stale', {}, 'warn', now));
  assert.deepEqual(Object.keys(warning), ['ts', 'svc', 'event', 'level']);
});
