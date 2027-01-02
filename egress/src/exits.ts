export type Family = 4 | 6;

export type Relay = {
  hostname: string;
  country_code: string;
  city_name: string;
  active: boolean;
  owned?: boolean;
  ipv4_addr_in: string;
  pubkey: string;
  socks_name?: string;
  socks_port?: number;
};

export type ExitInfo = {
  id: string;
  family: Family;
  country: string;
  city: string;
  socksName: string;
  socksPort: number;
};

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-v[46]$/;
const TRACE = /^[\w-]{1,64}$/;

/**
 * An exit is one address family of one server, because YouTube blocks the two separately:
 * `es-mad-wg-101` becomes `es-mad-101-v4` and `es-mad-101-v6`. No slash or dot, so the id fits in a
 * URL path and in a SOCKS5 user name.
 */
export const exitId = (hostname: string, family: Family) =>
  `${hostname.replace('-wg-', '-')}-v${family}`;

export const isExitId = (id: string) => ID.test(id);

const exitsOf = (relay: Relay): ExitInfo[] =>
  relay.socks_name
    ? ([4, 6] as const).map(family => ({
        id: exitId(relay.hostname, family),
        family,
        country: relay.country_code,
        city: relay.city_name,
        socksName: relay.socks_name as string,
        socksPort: relay.socks_port ?? 1080
      }))
    : [];

export const candidatesFrom = (relays: Relay[], countries: string[]) =>
  relays
    .filter(relay => relay.active && relay.socks_name)
    .filter(relay => !countries.length || countries.includes(relay.country_code))
    .flatMap(exitsOf);

/** The SOCKS5 user name is `<exit id>/<trace>`. */
export const parseUserName = (name: string) => {
  const slash = name.indexOf('/');
  if (slash < 0) return undefined;
  const exit = name.slice(0, slash);
  const trace = name.slice(slash + 1);
  if (!isExitId(exit) || !TRACE.test(trace)) return undefined;
  return { exit, trace };
};
