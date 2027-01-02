# viewtube-egress

An optional container that gives ViewTube a pool of addresses to reach YouTube from. It keeps one
[Mullvad](https://mullvad.net) WireGuard tunnel and uses Mullvad's SOCKS5 servers behind it as exits.
YouTube answers some addresses with "Sign in to confirm you're not a bot"; the egress finds exits that
are not refused, replaces them when they are, and spreads the videos over them.

ViewTube talks to it in two ways, both described in [`openapi.yaml`](openapi.yaml):

- **The HTTP API** (`/v1/status`, `/v1/exits`, `/v1/exits/{id}/reports`) lists the exits and takes
  ViewTube's reports about exits that were refused, failed or are slow.
- **The SOCKS5 proxy.** The user name `<exit id>/<trace>` picks the exit; the password is ignored. The
  trace is ViewTube's id for one video response and only ends up in the logs.

Neither has authentication. **Do not publish the ports.** Only ViewTube may reach them, for example on
a compose network that both are in.

## Setup

You need a Mullvad account and a host with the WireGuard kernel module, which every current Linux
kernel has.

1. On mullvad.net, open "WireGuard configuration", generate a key and choose a location near the
   host: all video passes through it. Exits can be in any country. The download appears after
   choosing one. One key is one device of your account.
2. Mount one of the downloaded `.conf` files at `/config/wg0.conf`, read-only. The egress takes the
   key, the address and the entry server from it.
3. Give the container `NET_ADMIN`.

```yaml
viewtube-egress:
  image: mauriceo/viewtube-egress
  restart: unless-stopped
  cap_add:
    - NET_ADMIN
  volumes:
    - ./mullvad.conf:/config/wg0.conf:ro
    - ./egress-state:/state
    - ./logs:/logs
```

The container runs as root, because creating the WireGuard device and its routes needs `NET_ADMIN`.
It has no other capability beyond Docker's defaults and needs no `privileged`. Only Mullvad's resolver
and the SOCKS5 servers are routed through the tunnel; everything else in the container keeps its
normal route.

To build the image yourself, from the repository root: `docker build -f egress/Dockerfile .`

## Settings

| Variable                  | Default                   | Meaning                                                                      |
| ------------------------- | ------------------------- | ---------------------------------------------------------------------------- |
| `EGRESS_WIREGUARD_CONFIG` | `/config/wg0.conf`        | The Mullvad WireGuard file                                                   |
| `EGRESS_ENTRY`            | the fastest near the file | The entry server to start with, by its Mullvad name, such as `ch-zrh-wg-001` |
| `EGRESS_COUNTRIES`        | all                       | Two-letter codes of the countries exits may be in, such as `es,fi,jp`        |
| `EGRESS_POOL_MIN`         | `4`                       | Fewest active exits                                                          |
| `EGRESS_POOL_MAX`         | `16`                      | Most active exits                                                            |
| `EGRESS_SPARES`           | `2`                       | Exits that passed the benchmark and are held ready                           |
| `EGRESS_OPENS_PER_HOUR`   | `40`                      | Videos opened through one exit in an hour at which it counts as full         |
| `EGRESS_MIN_MBPS`         | `2`                       | Slowest speed an exit may have, in the benchmark and in use                  |
| `EGRESS_CHECK_VIDEOS`     | `is8UDe2PhKQ,Nz9b0oJw69I` | Videos the benchmark opens. The speed of all exits comes from the first one. |
| `EGRESS_CHECKS_PER_HOUR`  | `20`                      | Most benchmarks in an hour, apart from those that follow a report            |
| `EGRESS_PROXY_PORT`       | `1080`                    | SOCKS5 port                                                                  |
| `EGRESS_HTTP_PORT`        | `8080`                    | API port                                                                     |
| `EGRESS_HOST`             | `0.0.0.0`                 | Address the API and the proxy listen on                                      |
| `EGRESS_STATE_DIR`        | `/state`                  | Keeps the pool and the relay list across restarts                            |
| `LOG_DIR`                 | `/logs`                   | Where the daily log files go                                                 |
| `LOG_RETENTION_DAYS`      | `30`                      | Days to keep them                                                            |
| `EGRESS_STATS_INTERVAL`   | `300`                     | Seconds between `egress.stats` lines                                         |

Choose check videos that YouTube refuses on blocked addresses. Many well-known videos open everywhere
and would let every exit pass.

Mount `/state`. Without it, every restart benchmarks the pool from the start, and each benchmark can
cost an exit some of its standing with YouTube.

## Exits

An exit is one address family of one Mullvad SOCKS5 server, because YouTube blocks the two
separately: the server `es-mad-wg-101` is the exits `es-mad-101-v4` and `es-mad-101-v6`. ViewTube
treats the ids as opaque.

| State       | Listed as  | Meaning                                                                |
| ----------- | ---------- | ---------------------------------------------------------------------- |
| `candidate` | not listed | Not benchmarked yet, or its bench is over. The proxy refuses it.       |
| `active`    | `active`   | Gets new videos                                                        |
| `spare`     | `checking` | Passed the benchmark and is held ready                                 |
| `checking`  | `checking` | ViewTube reported it; a benchmark decides                              |
| `benched`   | `benched`  | Failed a benchmark. 2 hours at first, doubling up to 48; a pass resets |

Exits that are listed keep carrying connections whatever their state, so a video that is already
playing on one goes on.

**Which exit is tried next** follows how near it is. At the start, once a day and after a change of
the entry server, the egress measures how long a connection to every SOCKS5 server takes, which
costs an exit nothing with YouTube. The next benchmark goes to one of the 12 nearest exits that were
not benched before. While all exits held are in one country, it goes to another country, because
ViewTube tries a video that is blocked in one country in another.

**The benchmark** opens a check video through the exit, streams its first 30 seconds at up to 1080p,
and opens a check video over four more connections. The exit passes if media arrives at
`EGRESS_MIN_MBPS` or more and at most one of the five connections is refused. It runs before an exit
is used, after a report, and when a benched exit is needed again. There is no regular check, and only
one benchmark runs at a time. It is there to find out whether YouTube refuses the exit; the speed
it measures only counts until the exit carries traffic.

**The speed of an exit in use** comes from its traffic, up to what the benchmark measured: one sample per megabyte, over the time the
bytes took to arrive, and the median of the last nine once there are three. Silences of more than
half a second do not count, and neither does anything that arrives while ViewTube's side is not
keeping up, so a viewer on a slow line or a paused video does not change an exit's speed. An active exit below `EGRESS_MIN_MBPS` is benched
at once, without a benchmark. One below ten times `EGRESS_MIN_MBPS` gives its place to a spare that
is more than 1.5 times as fast, at most once every 5 minutes. Above that an exit is fast enough: the
speed in use moves a lot from minute to minute, and ViewTube already gives faster exits more videos.

**The size of the pool** follows the load of the active exits. An exit's load is the higher of two
shares: videos opened in the last hour out of `EGRESS_OPENS_PER_HOUR`, and its current speed out of
what the benchmark measured. Above an average of 0.7 the pool grows by one exit, below 0.3 the slowest
one becomes a spare, at most once every 5 minutes.

**The entry server** is chosen by measuring. At the start the egress measures the round trip to the
server in the file and to up to five others in its country, those in the same city and Mullvad's own
first, and takes the fastest. With `EGRESS_ENTRY` it starts on that server without measuring.

**When most exits are slow at once**, it is the tunnel or the host. No exit is benched for it, and the
egress measures the other entry servers again and moves to the fastest, at most every ten minutes.
The exits keep their addresses.

**When the entry server stops answering** for three minutes, the tunnel is created again and
`/v1/status` says `ready: false` until the server answers. The container's health check follows
`ready`, after ten minutes for a new pool to find its first exit. If it does not within 45 seconds,
the egress moves to the fastest other entry server that answers, and goes on trying until one does.

## Logs

JSON lines on stdout and in `egress-YYYY-MM-DD.jsonl` in `LOG_DIR`. Every line starts with `ts` (UTC),
`svc` and `event`; `level` is only there for `warn` and `error`.

| Event                                                        | When                                        |
| ------------------------------------------------------------ | ------------------------------------------- |
| `egress.start`                                               | The daemon starts                           |
| `egress.wireguard-config`                                    | The WireGuard file is missing or invalid    |
| `tunnel.created`, `tunnel.up`, `tunnel.down`, `tunnel.stale` | The tunnel changes                          |
| `entry.check`                                                | An entry server's round trip was measured   |
| `relays.refresh`                                             | Mullvad's server list was read, daily       |
| `exits.survey`                                               | The SOCKS5 servers' latencies were measured |
| `exit.check`                                                 | A benchmark ended                           |
| `exit.state`                                                 | An exit changes its state                   |
| `exit.report`                                                | ViewTube reported an exit                   |
| `conn.close`                                                 | A proxied connection closed                 |
| `pool.resize`                                                | The pool grows or shrinks                   |
| `pool.all-slow`                                              | Most exits were slow, so none is benched    |
| `pool.checks-paused`                                         | Five benchmarks in a row ended in errors    |
| `egress.stats`                                               | Every 5 minutes                             |

`egress.stats` has `openSockets`. It should fall back to zero when nothing plays; if it keeps growing,
connections leak.

The private key is never logged, `egress.start` has the public key. The egress never sees who
watches: it gets video ids and traces, no addresses or accounts of viewers.

## Development

```bash
pnpm --filter ./egress run typecheck
pnpm --filter ./egress run test
```

Node runs the `.ts` files as they are, so they may only use syntax that can be erased.

`src/daemon.ts` only wires the parts together. `src/log.ts` is the same file as in `minter/`.

The tests need no tunnel and no network:

| File             | What it covers                                                                         |
| ---------------- | -------------------------------------------------------------------------------------- |
| `api.test.ts`    | The HTTP API, every answer checked against `openapi.yaml`                              |
| `proxy.test.ts`  | The SOCKS5 proxy, between stand-ins for a Mullvad SOCKS5 server and a destination      |
| `checks.test.ts` | When benchmarks run: one at a time, the hourly limit, the pause after errors           |
| `egress.test.ts` | The pool, benches, load, speed in use, which exit and entry come next, SOCKS5 messages |

They do not show that YouTube accepts an exit, or that the tunnel comes up: both need a Mullvad
account and the container.
