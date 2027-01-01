import { readFileSync } from 'node:fs';

const number = (name: string, fallback: number) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} is not a number: ${raw}`);
  return value;
};

const list = (name: string, fallback: string[] = []) => {
  const raw = process.env[name];
  if (!raw) return fallback;
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
};

export const VERSION = '1.0.0';
export const CONTRACT = 'v1';

export const config = {
  wireguardConfig: process.env.EGRESS_WIREGUARD_CONFIG ?? '/config/wg0.conf',
  entry: process.env.EGRESS_ENTRY,
  countries: list('EGRESS_COUNTRIES').map(country => country.toLowerCase()),
  poolMin: number('EGRESS_POOL_MIN', 4),
  poolMax: number('EGRESS_POOL_MAX', 16),
  spares: number('EGRESS_SPARES', 2),
  opensPerHour: number('EGRESS_OPENS_PER_HOUR', 40),
  minMbps: number('EGRESS_MIN_MBPS', 2),
  checkVideos: list('EGRESS_CHECK_VIDEOS', ['is8UDe2PhKQ', 'Nz9b0oJw69I']),
  checksPerHour: number('EGRESS_CHECKS_PER_HOUR', 20),
  proxyPort: number('EGRESS_PROXY_PORT', 1080),
  httpPort: number('EGRESS_HTTP_PORT', 8080),
  stateDir: process.env.EGRESS_STATE_DIR ?? '/state',
  logDir: process.env.LOG_DIR,
  logRetentionDays: number('LOG_RETENTION_DAYS', 30),
  statsIntervalSeconds: number('EGRESS_STATS_INTERVAL', 300)
};

export type WireguardConfig = {
  privateKey: string;
  address: string;
  peerPublicKey: string;
  peerEndpoint: string;
};

/** Reads the values of a Mullvad WireGuard file; only the IPv4 address is used. */
export const parseWireguardConfig = (text: string): WireguardConfig => {
  const values = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\w+)\s*=\s*(.+?)\s*$/.exec(line);
    if (match) values.set(match[1].toLowerCase(), match[2]);
  }
  const address = values
    .get('address')
    ?.split(',')
    .map(item => item.trim())
    .find(item => item.includes('.'));
  const privateKey = values.get('privatekey');
  const peerPublicKey = values.get('publickey');
  const peerEndpoint = values.get('endpoint');
  if (!privateKey || !address || !peerPublicKey || !peerEndpoint)
    throw new Error(
      'the WireGuard config needs PrivateKey, an IPv4 Address, PublicKey and Endpoint'
    );
  return { privateKey, address, peerPublicKey, peerEndpoint };
};

export const readWireguardConfig = () =>
  parseWireguardConfig(readFileSync(config.wireguardConfig, 'utf8'));
