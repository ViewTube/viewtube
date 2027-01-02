import { createHash, randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { expiresAt, isAttestation } from './contract.ts';
import type { Log } from './log.ts';

const SOCKET_PORT = 8790; // Also in extension/background.js.

type Page = { id: string; loadedAt: number; lastAttestationAt?: number };
type Minted = { token?: string; error?: string; ms?: number };
type Outcome = 'ok' | 'notready' | 'error';

/** What extension/background.js sends. */
type Message =
  | { type: 'hello'; page?: string }
  | { type: 'ping' }
  | { type: 'page-open'; page: string; loadedAt: number }
  | { type: 'page-ready'; page: string; msToReady: number }
  | { type: 'page-closed'; page: string; reason: string }
  | { type: 'minter-missing'; page: string; msWaited: number }
  | { type: 'request'; page: string; host: string; path: string; method: string; status: number }
  | ({ type: 'minted'; id: string } & Minted);

const parse = (data: unknown): Message | undefined => {
  try {
    return JSON.parse(String(data));
  } catch {
    return undefined;
  }
};

export class MintError extends Error {}

const round = (ms: number) => Math.round(ms * 100) / 100;
const hash = (token: string) => createHash('sha256').update(token).digest('hex').slice(0, 12);

/** The WebSocket to the extension, the pages it reports, and the mint requests to them. */
export class Channel {
  /** Since when there has been no socket or no page to mint on; the daemon restarts on these. */
  socketMissingSince: number | undefined = Date.now();
  pageMissingSince: number | undefined = Date.now();
  failuresInARow = 0;
  mints = 0;
  errors = 0;
  durations: number[] = [];

  private socket: WebSocket | undefined;
  private current: Page | undefined;
  private readonly pages = new Map<string, Page>();
  private readonly waiting = new Map<string, (minted: Minted) => void>();
  private readonly log: Log;
  private readonly mintTimeoutMs: number;

  constructor(log: Log, mintTimeoutMs: number) {
    this.log = log;
    this.mintTimeoutMs = mintTimeoutMs;
  }

  get ready(): boolean {
    return !!(this.socket && this.current);
  }

  get page(): Page | undefined {
    return this.current;
  }

  listen(port = SOCKET_PORT): WebSocketServer {
    const server = new WebSocketServer({ host: '127.0.0.1', port });
    server.on('connection', (socket, request) => {
      if (!request.headers.origin?.startsWith('chrome-extension://')) return socket.terminate();
      this.socket?.terminate();
      this.socket = socket;
      this.socketMissingSince = undefined;
      this.log('extension.connect');
      socket.on('message', data => {
        const message = parse(data);
        if (message) this.receive(message);
      });
      socket.on('close', code => {
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.socketMissingSince = Date.now();
        this.log('extension.disconnect', { reason: `code ${code}` });
      });
    });
    return server;
  }

  /** For a new browser: nothing of the old one's pages is left. */
  reset(): void {
    this.socket?.terminate();
    this.socket = undefined;
    this.current = undefined;
    this.pages.clear();
    this.failuresInARow = 0;
    this.socketMissingSince = this.pageMissingSince = Date.now();
    for (const answer of this.waiting.values()) answer({ error: 'browser restarted' });
  }

  recycle(reason: string): void {
    this.socket?.send(JSON.stringify({ type: 'recycle', reason }));
  }

  async mint(videoId: string, trace?: string): Promise<{ token: string; expiresAt: Date }> {
    const { socket, current: page } = this;
    const startedAt = performance.now();
    const record = (outcome: Outcome, minted: Minted = {}) => {
      this.mints++;
      if (outcome !== 'ok') this.errors++;
      if (outcome === 'ok') this.failuresInARow = 0;
      if (outcome === 'error') this.failuresInARow++;
      const ms = round(performance.now() - startedAt);
      this.durations.push(ms);
      this.log(
        'token.mint',
        {
          trace,
          videoId,
          page: page?.id,
          pageAge: page && Date.now() - page.loadedAt,
          ms,
          mintMs: minted.ms === undefined ? undefined : round(minted.ms),
          outcome,
          tokenHash: minted.token && hash(minted.token),
          error: minted.error
        },
        outcome === 'ok' ? undefined : 'warn'
      );
    };
    if (!socket || !page) {
      record('notready');
      throw new MintError('not ready');
    }

    const id = randomUUID();
    const minted = await new Promise<Minted>(resolve => {
      const timer = setTimeout(() => resolve({ error: 'timeout' }), this.mintTimeoutMs);
      this.waiting.set(id, answer => {
        clearTimeout(timer);
        resolve(answer);
      });
      socket.send(JSON.stringify({ type: 'mint', id, videoId }));
    });
    this.waiting.delete(id);

    if (!minted.token) {
      const notReady = String(minted.error).includes('notready');
      record(notReady ? 'notready' : 'error', minted);
      throw new MintError(minted.error ?? 'no token');
    }
    record('ok', minted);
    return { token: minted.token, expiresAt: expiresAt(page) };
  }

  private receive(message: Message): void {
    switch (message.type) {
      case 'hello':
        // A restarted worker has lost its pages and opens a new one.
        if (!message.page && this.current) this.lose(this.current, 'worker-restarted');
        break;
      case 'page-open':
        this.pages.set(message.page, { id: message.page, loadedAt: message.loadedAt });
        this.log('page.open', { page: message.page });
        break;
      case 'page-ready': {
        const page = this.pages.get(message.page);
        if (!page) break;
        const previous = this.current;
        this.current = page;
        this.pageMissingSince = undefined;
        this.failuresInARow = 0;
        this.log('page.ready', { page: page.id, msToReady: message.msToReady });
        if (previous && previous !== page)
          this.log('page.recycle', {
            page: previous.id,
            next: page.id,
            age: Date.now() - previous.loadedAt
          });
        break;
      }
      case 'page-closed': {
        const page = this.pages.get(message.page);
        if (page) this.lose(page, message.reason);
        break;
      }
      case 'minter-missing':
        this.log(
          'page.minter-missing',
          { page: message.page, msWaited: message.msWaited },
          'error'
        );
        break;
      case 'request': {
        const page = this.pages.get(message.page);
        if (page && isAttestation(message.path) && message.status === 200)
          page.lastAttestationAt = Date.now();
        this.log('page.request', {
          page: message.page,
          host: message.host,
          path: message.path,
          method: message.method,
          status: message.status
        });
        break;
      }
      case 'minted':
        this.waiting.get(message.id)?.(message);
        break;
    }
  }

  private lose(page: Page, reason: string): void {
    this.pages.delete(page.id);
    this.log('page.close', { page: page.id, age: Date.now() - page.loadedAt, reason });
    if (this.current !== page) return;
    this.current = undefined;
    this.pageMissingSince = Date.now();
  }
}
