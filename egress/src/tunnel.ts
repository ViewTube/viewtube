import { execFile } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { WireguardConfig } from './config.ts';
import type { Relay } from './exits.ts';
import { connectMs } from './latency.ts';
import { errorText, type Log } from './log.ts';

const run = promisify(execFile);
const DEVICE = 'wg0';
const MULLVAD_DNS = '10.64.0.1';
const PORT = 51820;
const STALE_AFTER_SECONDS = 180;
const FIRST_HANDSHAKE_WITHIN_MS = 45_000;
const NAME_KEPT_MS = 60000;
const SOCKS_NAME_KEPT_MS = 3600000;
const ENTRY_ANSWER_WITHIN_MS = 1500;
const SOCKS_ANSWER_WITHIN_MS = 2000;
const LATENCY_NAME = 'mullvad.net';

export type Entry = { name: string; publicKey: string; endpoint: string };

export const entryOf = (relay: Relay): Entry => ({
  name: relay.hostname,
  publicKey: relay.pubkey,
  endpoint: `${relay.ipv4_addr_in}:${PORT}`
});

/**
 * One kernel WireGuard device. Only Mullvad's own resolver and the SOCKS5 servers are routed
 * through it, so the container's other traffic, such as the HTTP API, keeps its normal route.
 */
export class Tunnel {
  entry: Entry;
  /** The server the device points at, which differs from `entry` while entries are measured. */
  private peer: Entry;
  publicKey = '';
  up = false;
  private createdAt = 0;
  private wireguard: WireguardConfig;
  private log: Log;
  private resolver = new Resolver({ timeout: 4000, tries: 2 });
  private routed = new Set<string>();
  private names = new Map<string, { address: string; until: number }>();

  constructor(wireguard: WireguardConfig, entry: Entry, log: Log) {
    this.wireguard = wireguard;
    this.entry = entry;
    this.peer = entry;
    this.log = log;
    this.resolver.setServers([MULLVAD_DNS]);
  }

  async create() {
    await run('ip', ['link', 'del', DEVICE]).catch(() => {});
    this.routed.clear();
    // `wg` reads the key from a file only.
    const directory = mkdtempSync(path.join(os.tmpdir(), 'wg-'));
    const keyFile = path.join(directory, 'key');
    try {
      writeFileSync(keyFile, `${this.wireguard.privateKey}\n`, { mode: 0o600 });
      await run('ip', ['link', 'add', DEVICE, 'type', 'wireguard']);
      await run('wg', ['set', DEVICE, 'private-key', keyFile]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    await this.setPeer(this.entry);
    await run('ip', ['addr', 'add', this.wireguard.address, 'dev', DEVICE]);
    await run('ip', ['link', 'set', DEVICE, 'mtu', '1380', 'up']);
    await this.route(MULLVAD_DNS);
    this.publicKey = (await run('wg', ['show', DEVICE, 'public-key'])).stdout.trim();
    this.createdAt = Date.now();
    this.up = true;
    this.log('tunnel.created', { entry: this.entry.name });
  }

  private async setPeer(entry: Entry) {
    await run('wg', [
      'set',
      DEVICE,
      'peer',
      entry.publicKey,
      'endpoint',
      entry.endpoint,
      'allowed-ips',
      '0.0.0.0/0',
      'persistent-keepalive',
      '25'
    ]);
    this.peer = entry;
  }

  private async usePeer(entry: Entry) {
    if (this.peer.publicKey === entry.publicKey) return;
    await run('wg', ['set', DEVICE, 'peer', this.peer.publicKey, 'remove']);
    await this.setPeer(entry);
  }

  /** Another entry server in the running tunnel. The exits keep their addresses. */
  async swapEntry(entry: Entry) {
    const old = this.entry;
    await this.usePeer(entry);
    if (old.publicKey === entry.publicKey) return;
    this.entry = entry;
    this.createdAt = Date.now();
    this.log('tunnel.created', { entry: entry.name, replaces: old.name });
  }

  /**
   * The round trip to an entry server in ms, or nothing if it does not answer. Mullvad's resolver
   * is answered by the entry server itself, so a lookup measures the way to it. Leaves the tunnel
   * on that server: call `swapEntry` with the one to keep.
   */
  async entryLatency(entry: Entry) {
    await this.usePeer(entry);
    const resolver = new Resolver({ timeout: ENTRY_ANSWER_WITHIN_MS, tries: 1 });
    resolver.setServers([MULLVAD_DNS]);
    let best: number | undefined;
    // The first lookup also carries the WireGuard handshake.
    for (let attempt = 0; attempt < 4; attempt++) {
      const startedAt = performance.now();
      try {
        await resolver.resolve4(LATENCY_NAME);
      } catch {
        return best;
      }
      const ms = performance.now() - startedAt;
      if (attempt && (best === undefined || ms < best)) best = ms;
    }
    return best === undefined ? undefined : Math.round(best * 10) / 10;
  }

  /** Time to connect to a SOCKS5 server through the tunnel, or nothing if it does not answer. */
  async socksLatency(name: string, port: number) {
    try {
      const address = await this.socksAddress(name);
      return await connectMs(address, port, SOCKS_ANSWER_WITHIN_MS);
    } catch {
      return undefined;
    }
  }

  private async handshakeAgeSeconds() {
    const { stdout } = await run('wg', ['show', DEVICE, 'latest-handshakes']);
    const at = Number(stdout.trim().split(/\s+/)[1] ?? 0);
    return at ? Math.round(Date.now() / 1000 - at) : undefined;
  }

  /**
   * Returns whether the last handshake was too old and the tunnel was created again. A recreated
   * tunnel counts as down until its entry server has answered.
   */
  async recreateIfStale() {
    try {
      const age = await this.handshakeAgeSeconds();
      if (age !== undefined && age <= STALE_AFTER_SECONDS) {
        if (!this.up) this.log('tunnel.up', { entry: this.entry.name, handshakeAgeSeconds: age });
        this.up = true;
        return false;
      }
      if (age === undefined && Date.now() - this.createdAt < FIRST_HANDSHAKE_WITHIN_MS) {
        return false;
      }
      this.log('tunnel.stale', { entry: this.entry.name, handshakeAgeSeconds: age }, 'warn');
    } catch (error) {
      this.log('tunnel.stale', { entry: this.entry.name, error: errorText(error) }, 'warn');
    }
    if (this.up) this.log('tunnel.down', { entry: this.entry.name });
    await this.create().catch(error =>
      this.log('tunnel.down', { entry: this.entry.name, error: errorText(error) }, 'warn')
    );
    this.up = false;
    return true;
  }

  private async route(address: string) {
    if (this.routed.has(address)) return;
    await run('ip', ['route', 'replace', `${address}/32`, 'dev', DEVICE]);
    this.routed.add(address);
  }

  private async lookup(name: string, keptMs: number) {
    const known = this.names.get(name);
    if (known && known.until > Date.now()) return known.address;
    const [address] = await this.resolver.resolve4(name);
    if (!address) throw new Error(`no address for ${name}`);
    if (this.names.size > 5000) this.names.clear();
    this.names.set(name, { address, until: Date.now() + keptMs });
    return address;
  }

  /** The address of a SOCKS5 server, which only Mullvad's resolver knows, routed into the tunnel. */
  async socksAddress(name: string) {
    const address = await this.lookup(name, SOCKS_NAME_KEPT_MS);
    await this.route(address);
    return address;
  }

  /** For exits over IPv4: the SOCKS5 servers prefer IPv6 when they resolve a name themselves. */
  resolve4(name: string) {
    return this.lookup(name, NAME_KEPT_MS);
  }

  async destroy() {
    this.up = false;
    await run('ip', ['link', 'del', DEVICE]).catch(() => {});
  }
}
