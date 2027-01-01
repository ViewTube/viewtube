import { fetch } from 'undici';
import { logEvent } from './events';
import type { components } from './minter.schema';

type Status = components['schemas']['Status'];
type Token = components['schemas']['Token'];

const SUPPORTED_IMPLEMENTATION_MAJOR = 'v1';
const TIMEOUT_MS = 2000;
const RETRY_AFTER_FAILURE_MS = 30000;
const RETRY_AFTER_NOT_READY_MS = 5000;
/** The cached response keeps a token for 5 minutes, and the video has to play after that. */
const MIN_TOKEN_LIFE_MS = 30 * 60000;

const baseUrl = () => process.env.VIEWTUBE_MINTER_URL?.replace(/\/+$/, '');

export const minterConfigured = (): boolean => !!baseUrl();

let up: boolean | undefined;
let downUntil = 0;

const setState = (nowUp: boolean, reason?: string, retryMs = RETRY_AFTER_FAILURE_MS) => {
  if (!nowUp) downUntil = Date.now() + retryMs;
  if (up === nowUp) return;
  up = nowUp;
  logEvent('minter.state', { up: nowUp, reason }, nowUp ? undefined : 'warn');
};

const request = (path: string, trace?: string) =>
  fetch(`${baseUrl()}/${SUPPORTED_IMPLEMENTATION_MAJOR}${path}`, {
    headers: trace ? { 'x-viewtube-trace': trace } : {},
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });

/** A minter that does not speak v1 or cannot mint tokens counts as absent. */
const checkStatus = async (): Promise<string | undefined> => {
  const response = await request('/status');
  if (!response.ok) return `status ${response.status}`;
  const status = (await response.json()) as Status;
  if (!status.capabilities?.includes('tokens')) return 'no tokens capability';
  return undefined;
};

export type MintResult = { token?: string; why?: string; ms: number };

/**
 * A token bound to this video, or the reason there is none. While the minter is down this answers
 * at once instead of making every video wait for the timeout.
 */
export const mintToken = async (videoId: string, trace: string): Promise<MintResult> => {
  const startedAt = performance.now();
  const result = (fields: Omit<MintResult, 'ms'>): MintResult => ({
    ...fields,
    ms: Math.round(performance.now() - startedAt)
  });

  if (!minterConfigured()) return result({ why: 'no-minter' });
  if (Date.now() < downUntil) return result({ why: 'minter-down' });

  try {
    if (!up) {
      const problem = await checkStatus();
      if (problem) {
        setState(false, problem);
        return result({ why: 'minter-down' });
      }
    }

    const response = await request(`/tokens/${videoId}`, trace);
    if (response.status === 503) {
      await response.body?.cancel();
      setState(false, 'not ready', RETRY_AFTER_NOT_READY_MS);
      return result({ why: 'minter-not-ready' });
    }
    if (!response.ok) {
      await response.body?.cancel();
      // A refused video id says nothing about the minter.
      if (response.status === 400) return result({ why: 'minter-refused-id' });
      setState(false, `status ${response.status}`);
      return result({ why: 'minter-down' });
    }

    const { token, expiresAt } = (await response.json()) as Token;
    setState(true);
    if (!token) return result({ why: 'minter-empty' });
    if (Date.parse(expiresAt) - Date.now() < MIN_TOKEN_LIFE_MS) return result({ why: 'expiring' });
    return result({ token });
  } catch (error) {
    setState(false, error?.name === 'TimeoutError' ? 'timeout' : String(error?.message ?? error));
    return result({ why: 'minter-down' });
  }
};
