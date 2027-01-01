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
import { createLog, errorText } from './log.ts';
import { Pool, type Saved } from './pool.ts';
import { Proxy } from './proxy.ts';
import { fetchRelays, savedRelays, type RelayList } from './relays.ts';
import { createStats } from './stats.ts';
import { entryOf, Tunnel, type Entry } from './tunnel.ts';

const DAY_MS = 86_400_000;
const TICK_MS = 15_000;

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
    .catch(error => log('tunnel.down', { entry: next.hostname, error: errorText(error) }, 'warn'));
};

const benchmarkPassword = randomBytes(24).toString('base64url');
const checks = new Checks({
  pool,
  log,
  checksPerHour: config.checksPerHour,
  tunnelUp: () => tunnel.up,
  benchmark: exit =>
    benchmark({
      exit: exit.id,
      proxyPort: config.proxyPort,
      password: benchmarkPassword,
      videos: config.checkVideos,
      minMbps: config.minMbps
    }),
  onAllSlow: async exit => {
    log('pool.all-slow', { exit: exit.id, entry: tunnel.entry.name }, 'warn');
    await tryAnotherEntry();
  },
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
  if (ticks++ % 2 === 0) {
    const wasUp = tunnel.up;
    // The first time the tunnel may only have lost its state. The second time the entry server is gone.
    if ((await tunnel.recreateIfStale()) && !wasUp) await tryAnotherEntry();
  }
  pool.rebalance(Date.now());
  await checks.next();
};
const runTick = () =>
  void tick().catch(error => log('egress.tick', { error: errorText(error) }, 'error'));
setInterval(runTick, TICK_MS);
runTick();

setInterval(async () => {
  try {
    useRelays(await fetchRelays(config.stateDir));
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
