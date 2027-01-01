/**
 * Keeps one normal browser on YouTube's home page under Xvfb and serves the minter contract
 * (openapi.yaml) by asking the extension in that browser for tokens.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createApi } from './api.ts';
import {
  browserFlags,
  browserVersion,
  displayReady,
  launchBrowser,
  memoryMb,
  startXvfb,
  type Browser
} from './browser.ts';
import { Channel } from './channel.ts';
import { readConfig } from './config.ts';
import { CONTRACT } from './contract.ts';
import { createLog, errorText } from './log.ts';
import { refusedZone, zoneName } from './timezone.ts';

const SUPERVISE_EVERY_MS = 5000;
const STATS_EVERY_MS = 5 * 60_000;
const EXTENSION_LIMIT_MS = 60_000;
const PAGE_LIMIT_MS = 3 * 60_000;
const MINT_FAILURES_LIMIT = 5;
// The page renews its attestation every 6 hours. Without a renewal its tokens run out earlier
// and earlier.
const RENEWAL_LIMIT_MS = 7 * 3_600_000;
const RECYCLE_RETRY_MS = 10 * 60_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const STABLE_AFTER_MS = 10 * 60_000;

const config = readConfig(process.env);
const log = createLog('minter', config.logDir, config.logRetentionDays);
const { version } = JSON.parse(
  readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')
);
const extension = path.join(import.meta.dirname, '../extension');

const refused = refusedZone();
if (refused) {
  log(
    'minter.refused-zone',
    {
      zone: refused,
      message:
        'YouTube refuses the tokens of a browser in this time zone. Set TZ to a zone that is ' +
        'never called Greenwich Mean Time or Coordinated Universal Time, such as Europe/Zurich.'
    },
    'error'
  );
  process.exit(1);
}

const channel = new Channel(log, config.mintTimeoutMs);
channel.listen();

let browser: Browser | undefined;
let launchedAt = 0;
let attempt = 0;
let restartReason: string | undefined;
let recycleAskedAt = 0;
let stopping = false;

const launch = () => {
  channel.reset();
  const started = launchBrowser(config.browser, extension, config.proxy);
  browser = started;
  launchedAt = Date.now();
  log('chrome.launch', { pid: started.child.pid });
  const ended = (fields: Record<string, unknown>) => {
    if (browser !== started) return;
    browser = undefined;
    const uptime = Date.now() - launchedAt;
    log('chrome.exit', { pid: started.child.pid, uptime, ...fields });
    if (stopping) return;
    if (uptime > STABLE_AFTER_MS) attempt = 0;
    const backoffMs = Math.min(1000 * 2 ** attempt++, BACKOFF_MAX_MS);
    log('chrome.restart', { reason: restartReason ?? 'exit', attempt, backoffMs }, 'warn');
    restartReason = undefined;
    setTimeout(launch, backoffMs);
  };
  started.child.once('exit', (code, signal) => ended({ code, signal }));
  started.child.once('error', error => ended({ error: errorText(error) }));
};

const restart = (reason: string) => {
  if (!browser || restartReason) return;
  restartReason = reason;
  browser.stop();
};

const recycle = (reason: string) => {
  if (Date.now() - recycleAskedAt < Math.min(RECYCLE_RETRY_MS, config.pageMaxAgeMs / 2)) return;
  recycleAskedAt = Date.now();
  channel.recycle(reason);
};

setInterval(() => {
  if (!browser) return;
  const now = Date.now();
  const { page } = channel;
  if (channel.socketMissingSince && now - channel.socketMissingSince > EXTENSION_LIMIT_MS)
    restart('no-extension');
  else if (channel.pageMissingSince && now - channel.pageMissingSince > PAGE_LIMIT_MS)
    restart('no-page');
  else if (channel.failuresInARow >= MINT_FAILURES_LIMIT) restart('mint-errors');
  else if (page && now - (page.lastAttestationAt ?? page.loadedAt) > RENEWAL_LIMIT_MS)
    recycle('no-renewal');
  else if (page && now - page.loadedAt > config.pageMaxAgeMs) recycle('age');
}, SUPERVISE_EVERY_MS);

setInterval(() => {
  const sorted = channel.durations.toSorted((a, b) => a - b);
  const percentile = (share: number) => sorted[Math.ceil(sorted.length * share) - 1];
  log('minter.stats', {
    mints: channel.mints,
    errors: channel.errors,
    p50: percentile(0.5),
    p99: percentile(0.99),
    page: channel.page?.id,
    pageAge: channel.page && Date.now() - channel.page.loadedAt,
    browserMemoryMb: browser?.child.pid ? memoryMb(browser.child.pid) : undefined
  });
  channel.mints = channel.errors = 0;
  channel.durations = [];
}, STATS_EVERY_MS);

const xvfb = startXvfb();
const stop = (code: number) => {
  if (stopping) return;
  stopping = true;
  browser?.stop();
  xvfb.kill();
  setTimeout(() => process.exit(code), 1500);
};
xvfb.once('exit', code => {
  if (stopping) return;
  log('minter.xvfb-exit', { code }, 'error');
  stop(1);
});
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));

const api = createApi(channel, version);
await api.listen({ port: config.port, host: config.host });

try {
  await displayReady();
} catch (error) {
  log('minter.no-display', { error: errorText(error) }, 'error');
  xvfb.kill();
  process.exit(1);
}
log('minter.start', {
  version,
  contract: CONTRACT,
  browser: browserVersion(config.browser),
  flags: browserFlags('<new for every start>', extension, config.proxy),
  timeZone: zoneName(new Date()),
  pageMaxAge: config.pageMaxAgeMs
});
launch();
