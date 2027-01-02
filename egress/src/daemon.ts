/**
 * Keeps one WireGuard tunnel and a pool of exits behind it, and serves the egress contract
 * (openapi.yaml) and the SOCKS5 proxy.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createApi } from './api.ts';
import { benchmark } from './benchmark.ts';
import { Checks } from './checks.ts';
import { readConfig, readWireguardConfig, type WireguardConfig } from './config.ts';
import { CONTRACT } from './contract.ts';
import { candidatesFrom } from './exits.ts';
import { entryChoices, survey } from './latency.ts';
import { createLog, errorText } from './log.ts';
import { Pool, type Saved } from './pool.ts';
import { Proxy } from './proxy.ts';
import { fetchRelays, savedRelays, type RelayList } from './relays.ts';
import { createStats } from './stats.ts';
import { entryOf, Tunnel, type Entry } from './tunnel.ts';

const DAY_MS = 86_400_000;
const TICK_MS = 15_000;
const ENTRY_CHOICES = 5;
const ENTRY_CHANGE_EVERY_MS = 10 * 60_000;
const SURVEY_AT_ONCE = 16;

const config = readConfig(process.env);
const log = createLog('egress', config.logDir, config.logRetentionDays);
const { version } = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')
);
const stateFile = path.join(config.stateDir, 'pool.json');

let wireguard: WireguardConfig;
try {
  wireguard = readWireguardConfig(config.wireguardConfig);
} catch (error) {
  log(
    'egress.wireguard-config',
    { file: config.wireguardConfig, message: errorText(error) },
    'error'
  );
  process.exit(1);
}

let relayList: RelayList;
const saved = savedRelays(config.stateDir);
if (saved && Date.now() - Date.parse(saved.date) < DAY_MS) relayList = saved;
else {
  try {
    relayList = await fetchRelays(config.stateDir);
  } catch (error) {
    if (!saved) throw error;
    log('relays.refresh', { error: errorText(error) }, 'warn');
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

const tunnel = new Tunnel(wireguard, firstEntry(), log);
await tunnel.create();

let pickingEntry = false;
let entryPickedAt = 0;
/**
 * Measures the entry servers near the current one and moves the tunnel to the one that answers
 * fastest. Without `keepCurrent`, the current one is left out: it is why this was called.
 */
const pickEntry = async (reason: 'start' | 'all-slow' | 'stale', keepCurrent: boolean) => {
  if (pickingEntry) return;
  pickingEntry = true;
  const current = tunnel.entry;
  let best: { entry: Entry; ms: number } | undefined;
  try {
    const choices = entryChoices(relayList.relays, relayNamed(current.name), ENTRY_CHOICES).map(
      entryOf
    );
    for (const entry of keepCurrent ? [current, ...choices] : choices) {
      const ms = await tunnel.entryLatency(entry);
      log('entry.check', { entry: entry.name, ms, reason });
      if (ms !== undefined && (!best || ms < best.ms)) best = { entry, ms };
    }
  } catch (error) {
    log('entry.check', { error: errorText(error), reason }, 'warn');
  }
  await tunnel
    .swapEntry(best?.entry ?? current)
    .catch(error => log('tunnel.down', { entry: current.name, error: errorText(error) }, 'warn'));
  entryPickedAt = Date.now();
  pickingEntry = false;
  if (reason !== 'start' && best && best.entry.name !== current.name) void surveyExits();
};
/** Slow exits are no reason to change the entry server again right after a change. */
const onAllSlow = async (exit: { id: string }) => {
  if (pickingEntry || Date.now() - entryPickedAt < ENTRY_CHANGE_EVERY_MS) return;
  log('pool.all-slow', { exit: exit.id, entry: tunnel.entry.name }, 'warn');
  await pickEntry('all-slow', false);
};
if (!config.entry) await pickEntry('start', true);
log('egress.start', {
  version,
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
  minMbps: config.minMbps,
  onAllSlow: exit => void onAllSlow(exit),
  onState: (exit, from, to, reason) => {
    log('exit.state', {
      exit: exit.id,
      from,
      to,
      reason,
      mbps: exit.mbps,
      benchedUntil:
        to === 'benched' && exit.benchUntil ? new Date(exit.benchUntil).toISOString() : undefined
    });
  },
  onResize: change => log('pool.resize', change)
});

const useRelays = (list: RelayList) => {
  relayList = list;
  const { added, removed } = pool.setCandidates(candidatesFrom(list.relays, config.countries));
  log('relays.refresh', {
    servers: list.relays.length,
    withSocks5: list.relays.filter(relay => relay.active && relay.socks_name).length,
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

let surveyed = false;
let surveying = false;
/** How near every SOCKS5 server is, so that the nearest exits are benchmarked first. */
async function surveyExits() {
  if (surveying) return;
  surveying = true;
  try {
    const ports = new Map([...pool.exits.values()].map(exit => [exit.socksName, exit.socksPort]));
    const latencies = await survey(
      [...ports.keys()],
      name => tunnel.socksLatency(name, ports.get(name) as number),
      SURVEY_AT_ONCE
    );
    pool.setLatencies(latencies);
    const answered = [...latencies.values()].filter(ms => ms !== undefined).sort((a, b) => a - b);
    log('exits.survey', {
      entry: tunnel.entry.name,
      servers: latencies.size,
      answered: answered.length,
      fastestMs: answered[0],
      medianMs: answered[Math.floor(answered.length / 2)]
    });
  } catch (error) {
    log('exits.survey', { error: errorText(error) }, 'warn');
  } finally {
    surveying = false;
    surveyed = true;
  }
}

const benchmarkPassword = randomBytes(24).toString('base64url');
const checks = new Checks({
  pool,
  log,
  checksPerHour: config.checksPerHour,
  tunnelUp: () => tunnel.up && surveyed && !pickingEntry,
  benchmark: exit =>
    benchmark({
      exit: exit.id,
      proxyPort: config.proxyPort,
      password: benchmarkPassword,
      videos: config.checkVideos,
      minMbps: config.minMbps
    }),
  onAllSlow,
  onChecked: saveState
});

const proxy = new Proxy(pool, tunnel, benchmarkPassword, log);
proxy.listen(config.proxyPort, config.host);
const api = createApi(pool, {
  log,
  version,
  proxyPort: config.proxyPort,
  ready: () => tunnel.up && pool.inState('active').length > 0,
  onReport: () => {
    pool.rebalance(Date.now());
    void checks.next();
  }
});
await api.listen({ port: config.httpPort, host: config.host });

let ticks = 0;
const tick = async () => {
  if (ticks++ % 2 === 0 && !pickingEntry) {
    const wasUp = tunnel.up;
    // The first time the tunnel may only have lost its state. The second time the entry server is gone.
    if ((await tunnel.recreateIfStale()) && !wasUp) await pickEntry('stale', false);
  }
  pool.rebalance(Date.now());
  await checks.next();
};
const runTick = () =>
  void tick().catch(error => log('egress.tick', { error: errorText(error) }, 'error'));
setInterval(runTick, TICK_MS);
runTick();
void surveyExits();

setInterval(async () => {
  try {
    useRelays(await fetchRelays(config.stateDir));
    void surveyExits();
  } catch (error) {
    log('relays.refresh', { error: errorText(error) }, 'warn');
  }
}, DAY_MS);

const stats = createStats(pool);
setInterval(() => {
  const { tunnelMbps, exits, ...counts } = stats(Date.now());
  log('egress.stats', {
    openSockets: proxy.sockets.size,
    ...counts,
    tunnels: [{ entry: tunnel.entry.name, mbps: tunnelMbps }],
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
