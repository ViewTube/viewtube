import net from 'node:net';
import { parseUserName } from './exits.ts';
import { errorText, type Log } from './log.ts';
import type { Exit, Pool } from './pool.ts';
import {
  AUTH_USER,
  REPLY,
  authReply,
  connectThrough,
  greetingReply,
  isConnect,
  parseAuth,
  parseGreeting,
  parseRequest,
  readMessage,
  requestReply
} from './socks.ts';
import type { Tunnel } from './tunnel.ts';

const HANDSHAKE_LIMIT_MS = 10000;
const CONNECT_LIMIT_MS = 10000;
const IDLE_LIMIT_MS = 10 * 60000;
/** A longer silence is the exit waiting for YouTube or for the next request, not a slow exit. */
const BURST_GAP_MS = 500;

/**
 * The SOCKS5 server for ViewTube. The user name `<exit id>/<trace>` picks the exit, and every
 * connection is chained through the tunnel to that exit's Mullvad SOCKS5 server.
 */
export class Proxy {
  readonly sockets = new Set<net.Socket>();
  private pool: Pool;
  private tunnel: Tunnel;
  /** Lets the benchmark use exits that are not in the pool yet. */
  private benchmarkPassword: string;
  private log: Log;

  constructor(pool: Pool, tunnel: Tunnel, benchmarkPassword: string, log: Log) {
    this.pool = pool;
    this.tunnel = tunnel;
    this.benchmarkPassword = benchmarkPassword;
    this.log = log;
  }

  listen(port: number, host?: string) {
    const server = net.createServer({ pauseOnConnect: true }, client => {
      this.track(client);
      this.serve(client).catch(() => client.destroy());
    });
    server.listen(port, host);
    return server;
  }

  private track(socket: net.Socket) {
    this.sockets.add(socket);
    socket.once('close', () => this.sockets.delete(socket));
    socket.on('error', () => {});
    socket.setTimeout(IDLE_LIMIT_MS, () => socket.destroy());
  }

  private async serve(client: net.Socket) {
    const handshake = setTimeout(() => client.destroy(), HANDSHAKE_LIMIT_MS);
    try {
      const { methods } = await readMessage(client, parseGreeting);
      if (!methods.includes(AUTH_USER)) return client.end(greetingReply(undefined));
      client.write(greetingReply(AUTH_USER));

      const { user, password } = await readMessage(client, parseAuth);
      const name = parseUserName(user);
      const exit = name && this.pool.exits.get(name.exit);
      const allowed = exit && (exit.state !== 'candidate' || password === this.benchmarkPassword);
      if (!name || !exit || !allowed) {
        this.log('conn.close', { exit: name?.exit, trace: name?.trace, outcome: 'refused' });
        return client.end(authReply(false));
      }
      client.write(authReply(true));

      const request = await readMessage(client, parseRequest);
      if (!isConnect(request.command)) return client.end(requestReply(REPLY.commandUnsupported));
      clearTimeout(handshake);
      await this.relay(client, exit, name.trace, request.host, request.port);
    } finally {
      clearTimeout(handshake);
    }
  }

  private async relay(client: net.Socket, exit: Exit, trace: string, host: string, port: number) {
    const startedAt = performance.now();
    const took = () => Math.round(performance.now() - startedAt);
    this.pool.noteConnection(exit, trace, Date.now());
    let bytesIn = 0;
    let bytesOut = 0;
    let connectMs: number | undefined;
    let upstream: net.Socket | undefined;
    let closed = false;

    const close = (outcome: string, error?: unknown) => {
      if (closed) return;
      closed = true;
      exit.openConnections--;
      // When one side closes, the other must too, or unread data piles up in the kernel.
      client.destroy();
      upstream?.destroy();
      this.log('conn.close', {
        trace,
        exit: exit.id,
        host,
        connectMs,
        ms: took(),
        bytesIn,
        bytesOut,
        outcome,
        error: error === undefined ? undefined : errorText(error)
      });
    };
    client.once('close', () => close(connectMs === undefined ? 'client-closed' : 'ok'));

    try {
      const address = await this.tunnel.socksAddress(exit.socksName);
      const target = exit.family === 4 && !net.isIP(host) ? await this.tunnel.resolve4(host) : host;
      if (closed) return;
      const socket = net.connect({ host: address, port: exit.socksPort });
      upstream = socket;
      this.track(socket);
      const limit = setTimeout(
        () => socket.destroy(new Error('connect timeout')),
        CONNECT_LIMIT_MS
      );
      try {
        await new Promise<void>((resolve, reject) =>
          socket.once('connect', resolve).once('error', reject).once('close', reject)
        );
        await connectThrough(socket, { host: target, port });
      } finally {
        clearTimeout(limit);
      }
      connectMs = took();
    } catch (error) {
      if (!closed) client.write(requestReply(REPLY.hostUnreachable));
      return close('connect-failed', error ?? new Error('closed'));
    }
    if (closed) return upstream.destroy();

    const exitSocket = upstream;
    exitSocket.once('close', () => close('ok'));
    exitSocket.once('error', error => close('error', error));
    client.once('error', error => close('client-error', error));
    // The time the bytes of a burst took to arrive, without the time the client was not reading:
    // a viewer on a slow line must not make the exit look slow.
    let lastChunkAt = 0;
    let pausedAt = 0;
    let pausedMs = 0;
    exitSocket.on('pause', () => (pausedAt = performance.now()));
    exitSocket.on('resume', () => {
      if (pausedAt) pausedMs += performance.now() - pausedAt;
      pausedAt = 0;
    });
    exitSocket.on('data', chunk => {
      bytesIn += chunk.length;
      const now = Date.now();
      this.pool.noteBytes(exit, chunk.length, now);
      const at = performance.now();
      const gap = at - lastChunkAt;
      if (lastChunkAt && gap <= BURST_GAP_MS + pausedMs)
        this.pool.noteDelivery(exit, chunk.length, Math.max(gap - pausedMs, 0), now);
      lastChunkAt = at;
      pausedMs = 0;
    });
    client.on('data', chunk => {
      bytesOut += chunk.length;
    });
    client.write(requestReply(REPLY.ok));
    exitSocket.pipe(client);
    client.pipe(exitSocket);
  }
}
