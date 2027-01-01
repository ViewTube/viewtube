import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createApi } from './api.ts';
import { benchmark } from './benchmark.ts';
import { config, CONTRACT, readWireguardConfig, VERSION } from './config.ts';
import { candidatesFrom, type Relay } from './exits.ts';
import { errorText, log, logError, removeOldLogs, warn } from './log.ts';
import { Pool, type Saved } from './pool.ts';
import { Proxy } from './proxy.ts';
import { fetchRelays, savedRelays, type RelayList } from './relays.ts';
import { entryOf, Tunnel, type Entry } from './tunnel.ts';

const DAY_MS = 24 * 3600000;
const TICK_MS = 15000;
const CHECK_GAP_MS = 10000;
const ERRORS_BEFORE_PAUSE = 5;
const PAUSE_AFTER_ERRORS_MS = 10 * 60000;
const stateFile = path.join(config.stateDir, 'pool.json');

const wireguard = readWireguardConfig();

let relayList: RelayList;
const saved = savedRelays();
if (saved && Date.now() - Date.parse(saved.date) < DAY_MS) relayList = saved;
else {
  try {
    relayList = await fetchRelays();
  } catch (error) {
    if (!saved) throw error;
    warn('relays.refresh', { error: errorText(error) });
    relayList = saved;
  }
}

const relayNamed = (name: string) => relayList.relays.find(relay => relay.hostname === name);
const firstEntry = (): Entry => {
  if (config.entry) {
    const relay = relayNamed(config.entry);
    if (!relay) throw new Error(`EGRESS_ENTRY ${config.entry} is not in the relay list`);
    return entryOf(relay);
  }
  const own = relayList.relays.find(relay => relay.pubkey === wireguard.peerPublicKey);
  return {
    name: own?.hostname ?? 'config',
    publicKey: wireguard.peerPublicKey,
    endpoint: wireguard.peerEndpoint
  };
};

const tunnel = new Tunnel(wireguard, firstEntry());
await tunnel.create();
log('egress.start', {
  version: VERSION,
  contract: CONTRACT,
  entry: tunnel.entry.name,
  publicKey: tunnel.publicKey,
  relayListDate: relayList.date
});

const pool = new Pool({
  min: config.poolMin,
  max: config.poolMax,
  spares: config.spares,
  opensPerHour: config.opensPerHour,
  onState: (exit, from, to, reason) => {
    log('exit.state', {
      exit: exit.id,
      from,
      to,
      reason,
      benchedUntil:
        to === 'benched' && exit.benchUntil ? new Date(exit.benchUntil).toISOString() : undefined
    });
  },
  onResize: change => log('pool.resize', change)
});

const useRelays = (list: RelayList) => {
  relayList = list;
  const relays: Relay[] = list.relays;
  const { added, removed } = pool.setCandidates(candidatesFrom(relays, config.countries));
  log('relays.refresh', {
    servers: relays.length,
    withSocks5: relays.filter(relay => relay.active && relay.socks_name).length,
    candidates: pool.exits.size,
    added,
    removed
  });
};
useRelays(relayList);

try {
  pool.restore(JSON.parse(readFileSync(stateFile, 'utf8')) as Saved[], Date.now());
} catch {
  // Nothing saved: every exit starts as a candidate.
}
const saveState = () => {
  try {
    writeFileSync(stateFile, JSON.stringify(pool.save()));
  } catch {
    // Without a state directory a restart benchmarks the pool again.
  }
};

const benchmarkPassword = randomBytes(24).toString('base64url');
const proxy = new Proxy(pool, tunnel, benchmarkPassword);
proxy.listen(config.proxyPort);
await createApi(pool, {
  ready: () => tunnel.up && pool.inState('active').length > 0,
  proxyPort: config.proxyPort,
  onReport: () => {
    pool.rebalance(Date.now());
    void checkNext();
  }
}).listen({ port: config.httpPort, host: '0.0.0.0' });

const tryAnotherEntry = async () => {
  const current = relayNamed(tunnel.entry.name);
  const others = relayList.relays.filter(
    relay => relay.active && relay.hostname !== tunnel.entry.name
  );
  const near = others.filter(relay => relay.country_code === current?.country_code);
  const choices = near.length ? near : others;
  const owned = choices.filter(relay => relay.owned);
  const from = owned.length ? owned : choices;
  const next = from[Math.floor(Math.random() * from.length)];
  if (!next) return;
  await tunnel
    .swapEntry(entryOf(next))
    .catch(error => warn('tunnel.down', { entry: next.hostname, error: errorText(error) }));
};

let checking = false;
let lastCheckAt = 0;
let errorsInARow = 0;
let pausedUntil = 0;
const checkTimes: number[] = [];

/** One benchmark at a time, paced, because each may cost an exit some of its standing. */
const checkNext = async () => {
  const now = Date.now();
  if (checking || !tunnel.up || now < pausedUntil || now - lastCheckAt < CHECK_GAP_MS) return;
  while (checkTimes.length && checkTimes[0] < now - 3600000) checkTimes.shift();
  const next = pool.nextCheck();
  if (!next) return;
  if (checkTimes.length >= config.checksPerHour && next.reason !== 'report') return;

  checking = true;
  checkTimes.push(now);
  const { exit, reason } = next;
  let applied = false;
  try {
    const result = await benchmark({
      exit: exit.id,
      proxyPort: config.proxyPort,
      password: benchmarkPassword,
      videos: config.checkVideos,
      minMbps: config.minMbps
    });
    log('exit.check', {
      exit: exit.id,
      reason,
      outcome: result.outcome,
      openMs: result.openMs,
      mbps: result.mbps,
      video: result.video,
      reachedSeconds: result.reachedSeconds,
      refused: result.refused,
      opens: result.opens,
      detail: result.detail
    });

    errorsInARow = result.outcome === 'error' ? errorsInARow + 1 : 0;
    if (errorsInARow >= ERRORS_BEFORE_PAUSE) {
      // So many errors in a row point at the tunnel or the machine rather than at the exits.
      errorsInARow = 0;
      pausedUntil = Date.now() + PAUSE_AFTER_ERRORS_MS;
      warn('pool.checks-paused', { until: new Date(pausedUntil).toISOString() });
    }

    applied = true;
    if (pool.applyCheck(exit, result.outcome, result.mbps, Date.now()) === 'all-slow') {
      warn('pool.all-slow', { exit: exit.id, entry: tunnel.entry.name });
      await tryAnotherEntry();
    }
    pool.rebalance(Date.now());
    saveState();
  } catch (error) {
    logError('exit.check', { exit: exit.id, reason, outcome: 'error', detail: errorText(error) });
    if (!applied) pool.applyCheck(exit, 'error', undefined, Date.now());
  } finally {
    lastCheckAt = Date.now();
    checking = false;
  }
};

let ticks = 0;
const tick = async () => {
  if (ticks++ % 2 === 0) {
    const wasUp = tunnel.up;
    // The first time the tunnel may only have lost its state. The second time the entry server is gone.
    if ((await tunnel.check()) && !wasUp) await tryAnotherEntry();
  }
  pool.rebalance(Date.now());
  await checkNext();
};
setInterval(
  () => void tick().catch(error => logError('egress.tick', { error: errorText(error) })),
  TICK_MS
);
void tick();

setInterval(async () => {
  removeOldLogs();
  try {
    useRelays(await fetchRelays());
  } catch (error) {
    warn('relays.refresh', { error: errorText(error) });
  }
}, DAY_MS);
removeOldLogs();

const previous = new Map<string, { connections: number; videos: number; bytes: number }>();
setInterval(() => {
  const now = Date.now();
  let tunnelMbps = 0;
  const exits = [...pool.exits.values()]
    .filter(exit => exit.state !== 'candidate' || exit.openConnections || previous.has(exit.id))
    .map(exit => {
      const before = previous.get(exit.id) ?? { connections: 0, videos: 0, bytes: 0 };
      const mbps = exit.speed.mbps(now);
      tunnelMbps += mbps;
      previous.set(exit.id, {
        connections: exit.newConnections,
        videos: exit.openedVideos,
        bytes: exit.bytes
      });
      return {
        exit: exit.id,
        state: exit.state,
        openConnections: exit.openConnections,
        newConnections: exit.newConnections - before.connections,
        openedVideos: exit.openedVideos - before.videos,
        bytes: exit.bytes - before.bytes,
        mbps: Math.round(mbps * 10) / 10,
        load: Math.round(pool.load(exit, now) * 100) / 100
      };
    });
  for (const [id] of previous) {
    const exit = pool.exits.get(id);
    if (!exit || (exit.state === 'candidate' && !exit.openConnections)) previous.delete(id);
  }
  log('egress.stats', {
    openSockets: proxy.sockets.size,
    active: pool.inState('active').length,
    spares: pool.inState('spare').length,
    checking: pool.inState('checking').length,
    benched: pool.inState('benched').length,
    target: pool.target,
    tunnels: [{ entry: tunnel.entry.name, mbps: Math.round(tunnelMbps * 10) / 10 }],
    exits
  });
}, config.statsIntervalSeconds * 1000);

const stop = async () => {
  saveState();
  await tunnel.destroy();
  process.exit(0);
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
