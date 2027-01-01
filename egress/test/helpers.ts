import assert from 'node:assert/strict';
import { candidatesFrom, type Relay } from '../src/exits.ts';
import { Pool } from '../src/pool.ts';

export const relay = (hostname: string, extra: Partial<Relay> = {}): Relay => ({
  hostname,
  country_code: hostname.slice(0, 2),
  city_name: 'City',
  active: true,
  ipv4_addr_in: '192.0.2.1',
  pubkey: 'key',
  socks_name: `${hostname.replace('-wg-', '-wg-socks5-')}.relays.mullvad.net`,
  socks_port: 1080,
  ...extra
});

export const poolOf = (
  servers: number,
  options: Partial<ConstructorParameters<typeof Pool>[0]> = {}
) => {
  const pool = new Pool({
    min: 2,
    max: 4,
    spares: 1,
    opensPerHour: 40,
    random: () => 0,
    ...options
  });
  pool.setCandidates(
    candidatesFrom(
      Array.from({ length: servers }, (_, index) => relay(`es-mad-wg-10${index}`)),
      []
    ).filter(exit => exit.family === 4)
  );
  return pool;
};

/** Lets the next exit pass its benchmark. */
export const pass = (pool: Pool, now: number, mbps = 20) => {
  const next = pool.nextCheck();
  assert.ok(next);
  pool.applyCheck(next.exit, 'ok', mbps, now);
  pool.rebalance(now);
  return next.exit;
};
