import { readFileSync } from 'node:fs';

const readNumber = (env: NodeJS.ProcessEnv, name: string, fallback: number): number => {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} is not a number: ${raw}`);
  return value;
};

const readList = (env: NodeJS.ProcessEnv, name: string, fallback: string[] = []): string[] => {
  const raw = env[name];
  if (!raw) return fallback;
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
};

export const readConfig = (env: NodeJS.ProcessEnv) => ({
  host: env.EGRESS_HOST || '0.0.0.0',
  httpPort: readNumber(env, 'EGRESS_HTTP_PORT', 8080),
  proxyPort: readNumber(env, 'EGRESS_PROXY_PORT', 1080),
  wireguardConfig: env.EGRESS_WIREGUARD_CONFIG || '/config/wg0.conf',
  entry: env.EGRESS_ENTRY || undefined,
  countries: readList(env, 'EGRESS_COUNTRIES').map(country => country.toLowerCase()),
  poolMin: readNumber(env, 'EGRESS_POOL_MIN', 4),
  poolMax: readNumber(env, 'EGRESS_POOL_MAX', 16),
  spares: readNumber(env, 'EGRESS_SPARES', 2),
  opensPerHour: readNumber(env, 'EGRESS_OPENS_PER_HOUR', 40),
  minMbps: readNumber(env, 'EGRESS_MIN_MBPS', 2),
  checkVideos: readList(env, 'EGRESS_CHECK_VIDEOS', ['is8UDe2PhKQ', 'Nz9b0oJw69I']),
  checksPerHour: readNumber(env, 'EGRESS_CHECKS_PER_HOUR', 20),
  stateDir: env.EGRESS_STATE_DIR || '/state',
  statsIntervalSeconds: readNumber(env, 'EGRESS_STATS_INTERVAL', 300),
  logDir: env.LOG_DIR || undefined,
  logRetentionDays: readNumber(env, 'LOG_RETENTION_DAYS', 30)
});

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

export const readWireguardConfig = (file: string): WireguardConfig =>
  parseWireguardConfig(readFileSync(file, 'utf8'));
