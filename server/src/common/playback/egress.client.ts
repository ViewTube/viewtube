import { socksDispatcher } from 'fetch-socks';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fetch, type Dispatcher } from 'undici';
import type { components } from './egress.schema';
import { logEvent } from './events';

export type Exit = components['schemas']['Exit'];
export type ReportKind = components['schemas']['Report']['kind'];
type Status = components['schemas']['Status'];

const SUPPORTED_MAJOR = 'v1';
const TIMEOUT_MS = 2000;
const EXITS_MAX_AGE_MS = 60000;
const RETRY_AFTER_FAILURE_MS = 30000;
const DISPATCHER_IDLE_MS = 90000;
/** Requests that belong to no playback share one trace, so the egress counts them as one video. */
const NO_PLAYBACK_TRACE = 'other';

const baseUrl = () => process.env.VIEWTUBE_EGRESS_URL?.replace(/\/+$/, '');

export const egressConfigured = (): boolean => !!baseUrl();

let up: boolean | undefined;
let downUntil = 0;
let exits: Array<Exit> = [];
let exitsAt = 0;
let proxyPort: number | undefined;
let refreshing: Promise<void> | undefined;

const setState = (nowUp: boolean, reason?: string) => {
  if (!nowUp) {
    downUntil = Date.now() + RETRY_AFTER_FAILURE_MS;
    exits = [];
    proxyPort = undefined;
  }
  if (up === nowUp) return;
  up = nowUp;
  logEvent('egress.state', { up: nowUp, reason }, nowUp ? undefined : 'warn');
};

const request = (path: string, init: { method?: string; body?: string } = {}) =>
  fetch(`${baseUrl()}/${SUPPORTED_MAJOR}${path}`, {
    ...init,
    headers: init.body ? { 'content-type': 'application/json' } : {},
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });

const refresh = async (): Promise<void> => {
  try {
    if (proxyPort === undefined) {
      const response = await request('/status');
      if (!response.ok) throw new Error(`status ${response.status}`);
      const status = (await response.json()) as Status;
      // An egress that does not speak v1 or has no exits to offer counts as absent.
      if (!status.capabilities?.includes('exits') || status.proxy?.protocol !== 'socks5') {
        throw new Error('no socks5 exits capability');
      }
      proxyPort = status.proxy.port;
    }
    const response = await request('/exits');
    if (!response.ok) throw new Error(`status ${response.status}`);
    exits = ((await response.json()) as { exits: Array<Exit> }).exits ?? [];
    exitsAt = Date.now();
    setState(true);
  } catch (error) {
    setState(false, error?.name === 'TimeoutError' ? 'timeout' : String(error?.message ?? error));
  }
};

const refreshOnce = (): Promise<void> =>
  (refreshing ??= refresh().finally(() => (refreshing = undefined)));

const currentExits = async (): Promise<Array<Exit>> => {
  if (!egressConfigured()) return [];
  const stale = Date.now() - exitsAt > EXITS_MAX_AGE_MS;
  if (stale && Date.now() >= downUntil) await refreshOnce();
  return exits;
};

/**
 * Asks the egress at once whether it is still there. For when a request through it has failed:
 * if the egress itself is gone, what follows must not wait for the list to get old.
 */
export const recheckEgress = async (): Promise<void> => {
  if (egressConfigured()) await refreshOnce();
};

// Also without traffic, so that the log shows when the egress went away and came back.
setInterval(() => {
  if (egressConfigured() && Date.now() >= downUntil) void refreshOnce();
}, EXITS_MAX_AGE_MS / 3).unref();

/** Whether the egress knows this exit, in any state: running videos stay on a benched one. */
export const isKnownExit = async (id: string): Promise<boolean> =>
  (await currentExits()).some(exit => exit.id === id);

export const isActiveExit = async (id: string): Promise<boolean> =>
  (await currentExits()).some(exit => exit.id === id && exit.state === 'active');

export const countryOfExit = async (id: string): Promise<string | undefined> =>
  (await currentExits()).find(exit => exit.id === id)?.country;

/**
 * An active exit for a new video, at random but weighted by free capacity. Always taking the best
 * one would send every process to the same exit until the list is read again.
 */
export const pickExit = async (
  avoid: { exits?: Array<string>; country?: string } = {}
): Promise<string | undefined> => {
  const candidates = (await currentExits()).filter(
    exit =>
      exit.state === 'active' && !avoid.exits?.includes(exit.id) && exit.country !== avoid.country
  );
  if (!candidates.length) return undefined;

  const weights = candidates.map(exit => Math.max(exit.mbps * (1 - exit.load), 0.01));
  let target = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    target -= weight;
    if (target <= 0) return candidates[index].id;
  }
  return candidates.at(-1).id;
};

export const reportExit = (id: string, kind: ReportKind, videoId: string, trace: string): void => {
  request(`/exits/${encodeURIComponent(id)}/reports`, {
    method: 'POST',
    body: JSON.stringify({ kind, videoId, trace })
  })
    .then(response => response.body?.cancel())
    .catch(() => {});
  // The egress takes the exit out; until the list is read again it would still look active here.
  if (kind !== 'unplayable') {
    exits = exits.map(exit => (exit.id === id ? { ...exit, state: 'checking' } : exit));
  }
};

const dispatchers = new Map<string, { dispatcher: Dispatcher; usedAt: number }>();

/**
 * Connections to YouTube through one exit. The egress reads the exit and the trace from the SOCKS5
 * user name, so each pair gets connections of its own, kept while they are in use.
 */
export const egressDispatcher = (exit: string, trace: string): Dispatcher | undefined => {
  if (proxyPort === undefined) return undefined;
  const key = `${exit}/${trace}`;
  let entry = dispatchers.get(key);
  if (!entry) {
    const dispatcher = socksDispatcher(
      {
        type: 5,
        host: new URL(baseUrl()).hostname,
        port: proxyPort,
        userId: key,
        // The egress ignores it, but a SOCKS5 client sends no user name without one.
        password: 'viewtube'
      },
      { keepAliveTimeout: 60000, headersTimeout: 15000 }
    );
    entry = { dispatcher, usedAt: Date.now() };
    dispatchers.set(key, entry);
  }
  entry.usedAt = Date.now();
  return entry.dispatcher;
};

/** YouTube keeps refusing a connection it has refused once, so the next try needs a new one. */
export const dropEgressDispatcher = (exit: string, trace: string): void => {
  const key = `${exit}/${trace}`;
  dispatchers
    .get(key)
    ?.dispatcher.destroy()
    .catch(() => {});
  dispatchers.delete(key);
};

setInterval(() => {
  for (const [key, entry] of dispatchers) {
    if (Date.now() - entry.usedAt < DISPATCHER_IDLE_MS) continue;
    entry.dispatcher.close().catch(() => {});
    dispatchers.delete(key);
  }
}, 30000).unref();

const playback = new AsyncLocalStorage<string>();

/** Requests made inside `work` reach the egress under this trace. */
export const withTrace = <T>(trace: string, work: () => Promise<T>): Promise<T> =>
  playback.run(trace, work);

export const currentTrace = (): string => playback.getStore() ?? NO_PLAYBACK_TRACE;

/** The dispatcher for YouTube traffic that is not bound to an exit: any active one. */
export const anyEgressDispatcher = async (): Promise<Dispatcher | undefined> => {
  const exit = await pickExit();
  return exit ? egressDispatcher(exit, NO_PLAYBACK_TRACE) : undefined;
};
