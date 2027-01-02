# ViewTube minter

An optional container for ViewTube. Without a token that YouTube accepts, nearly every video stops
after about a minute. YouTube only accepts tokens from the minter in its own page, in a normal
browser. This container keeps one Chromium on YouTube's home page and asks that minter for one token
per video.

ViewTube uses it when `VIEWTUBE_MINTER_URL` points to it, and works as before without it.

```
ViewTube ── HTTP /v1 ──▶ daemon ── WebSocket ──▶ extension ──▶ YouTube home tab
                         (src/)                  (extension/)
```

- `src/daemon.ts` starts Xvfb and Chromium with the extension, restarts the browser when needed and
  serves the API in [`openapi.yaml`](openapi.yaml).
- `extension/background.js` holds the socket to the daemon and the YouTube tab.
- `extension/page.js` runs in the page and calls YouTube's minter.

Tokens are bound to the video only, not to an address or a viewer, so one minter can serve several
ViewTube instances. The API has no authentication: **do not publish its port.**

## Running

```bash
docker build -f minter/Dockerfile -t viewtube-minter .   # from the repository root
docker run -d --memory 1500m viewtube-minter
curl http://<container>:8080/v1/tokens/<video id>
```

| Variable              | Default             | Meaning                                                  |
| --------------------- | ------------------- | -------------------------------------------------------- |
| `TZ`                  | `Europe/Zurich`     | The browser's time zone, see below                       |
| `MINTER_PORT`         | `8080`              | Port of the API                                          |
| `MINTER_HOST`         | `0.0.0.0`           | Address the API listens on                               |
| `MINTER_PROXY`        |                     | Proxy for the browser, as Chromium's `--proxy-server`    |
| `MINTER_PAGE_MAX_AGE` | `24h`               | After this time the YouTube tab is replaced by a new one |
| `MINTER_MINT_TIMEOUT` | `10s`               | How long one mint may take                               |
| `MINTER_BROWSER`      | `/usr/bin/chromium` | The browser to start                                     |
| `LOG_DIR`             | `/logs`             | Directory for the log files, writable for uid 1000       |
| `LOG_RETENTION_DAYS`  | `30`                | Log files older than this are deleted                    |

Durations take `ms`, `s`, `m`, `h` or `d`.

- **Memory:** the browser takes 200 MB to 1 GB. A limit of 1.5 GB is enough.
- **Architectures:** amd64 and arm64, which are the ones Debian builds Chromium for.
- **Port 8790** on the container's loopback is the socket between the daemon and the extension.

## Time zone

**The browser must not run in UTC or in a zone whose clock says "Greenwich Mean Time".** YouTube then
refuses most tokens, and nothing reports it: the page mints as usual and videos still stop after a
minute. The zone does not have to match the address.

The image sets `TZ=Europe/Zurich`. The daemon does not start in UTC, or in a zone that is called
Greenwich Mean Time at any time of the year, such as Europe/London, Europe/Dublin or
Atlantic/Reykjavik. Europe/Lisbon works.

## What must stay as it is

YouTube also refuses tokens, again without an error, from a browser that

- runs headless,
- was started with `--enable-automation`, which puppeteer and playwright do by default,
- sends another user agent than its own.

So `src/browser.ts` starts a normal Chromium under Xvfb and passes only the flags listed there.

## Tokens and pages

- A token is valid for 24 hours, counted from the page's last attestation before the mint. The page
  renews its attestation every 6 hours, so `expiresAt` is 18 to 24 hours away.
- The tab is replaced every `MINTER_PAGE_MAX_AGE`, and at once when no renewal was seen for 7 hours.
  The old tab answers until the new one has minted its first token.
- Every browser start uses a new profile. The browser is restarted when it exits, when the extension
  does not connect within a minute, when no page gets ready within three minutes, or after five failed
  mints in a row. The wait between restarts doubles up to five minutes.
- `page.minter-missing` in the log means the extension did not find YouTube's minter. That is what a
  rename in YouTube's code looks like, and it needs a new version of `extension/page.js`.

## Logs

JSON lines on stdout and in `minter-YYYY-MM-DD.jsonl` (UTC) in `LOG_DIR`. Every line starts with
`ts`, `svc` and `event`; `level` is only there for `warn` and `error`. Durations are in milliseconds.
Tokens are never logged, only `tokenHash`, the first 12 hex characters of their SHA-256.

| Event                                       | When                                         | Fields                                                                                           |
| ------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `minter.start`                              | the daemon starts                            | version, contract, browser, flags, timeZone, pageMaxAge                                          |
| `minter.no-display`, `minter.xvfb-exit`     | Xvfb did not start, or exited                | error, code                                                                                      |
| `minter.refused-zone`                       | the time zone is one YouTube refuses         | zone                                                                                             |
| `chrome.launch`, `chrome.exit`              |                                              | pid, uptime, code, signal                                                                        |
| `chrome.restart`                            |                                              | reason (`exit`, `no-extension`, `no-page`, `mint-errors`), attempt, backoffMs                    |
| `extension.connect`, `extension.disconnect` |                                              | reason                                                                                           |
| `page.open`, `page.ready`, `page.close`     |                                              | page, msToReady (load to first token), age, reason                                               |
| `page.recycle`                              | a new tab took over                          | page, next, age                                                                                  |
| `page.minter-missing`                       | YouTube's minter was not found               | page, msWaited                                                                                   |
| `page.request`                              | each request of the tab to YouTube or Google | page, host, path, method, status                                                                 |
| `token.mint`                                | each mint                                    | trace, videoId, page, pageAge, ms, mintMs, outcome (`ok`, `notready`, `error`), tokenHash, error |
| `minter.stats`                              | every 5 minutes                              | mints, errors, p50, p99, page, pageAge, browserMemoryMb                                          |

`att/get` among the `page.request` lines is the page renewing its attestation.

## Checking a new browser version

A browser that YouTube refuses mints without any error, so a new Chromium version, base image or
architecture has to be checked by playing a video:

1. Start a fresh container and ask it for a token for a video that stops after a minute without one.
2. Play that video past two minutes with the token, and once without it as the control. The control
   has to stop, or the run says nothing.
3. Repeat with at least three fresh containers. A single pass can be luck.

## Development

```bash
pnpm --filter ./minter run typecheck
pnpm --filter ./minter run test
MINTER_BROWSER=/path/to/chromium LOG_DIR=./logs pnpm --filter ./minter run start   # needs Xvfb
```

Node runs the `.ts` files as they are, so they may only use syntax that can be erased.

`src/log.ts` is the same file as in `egress/`.

The tests need no browser and no network:

| File               | What it covers                                                                 |
| ------------------ | ------------------------------------------------------------------------------ |
| `api.test.ts`      | The HTTP API, every answer checked against `openapi.yaml`                      |
| `channel.test.ts`  | The WebSocket to the extension, with a stand-in for the extension              |
| `contract.test.ts` | Expiry of tokens, video ids, durations, time zones and the format of log lines |

They do not show that YouTube accepts the tokens. For that, see "Checking a new browser version" above.
