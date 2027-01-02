import assert from 'node:assert/strict';
import net, { type AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { candidatesFrom } from '../src/exits.ts';
import { Pool, type Exit } from '../src/pool.ts';
import { Proxy } from '../src/proxy.ts';
import {
  AUTH_USER,
  REPLY,
  encodeAddress,
  greetingReply,
  parseGreeting,
  parseRequest,
  readMessage,
  requestReply,
  type Target
} from '../src/socks.ts';
import type { Tunnel } from '../src/tunnel.ts';
import { relay } from './helpers.ts';

type Line = { event: string } & Record<string, unknown>;

const BENCHMARK_PASSWORD = 'benchmark-password';
const RESOLVED = '127.0.0.1';

const listen = (t: TestContext, onConnection: (socket: net.Socket) => void) =>
  new Promise<number>(resolve => {
    const sockets = new Set<net.Socket>();
    const server = net.createServer(socket => {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.once('close', () => sockets.delete(socket));
      onConnection(socket);
    });
    t.after(() => {
      for (const socket of sockets) socket.destroy();
      server.close();
    });
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });

const until = async (condition: () => boolean) => {
  for (let tries = 0; tries < 200 && !condition(); tries++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.ok(condition(), 'condition not met in time');
};

/**
 * The proxy between three stand-ins: a destination that echoes, the SOCKS5 server of a Mullvad
 * relay, and a tunnel that knows where that server is.
 */
const setup = async (t: TestContext) => {
  const destination = await listen(t, socket => socket.pipe(socket));

  const asked: Target[] = [];
  const upstreamSockets: net.Socket[] = [];
  const relayPort = await listen(t, async socket => {
    upstreamSockets.push(socket);
    try {
      await readMessage(socket, parseGreeting);
      socket.write(greetingReply(0));
      const request = await readMessage(socket, parseRequest);
      asked.push({ host: request.host, port: request.port });
      const out = net.connect(destination, '127.0.0.1');
      out.on('error', () => socket.destroy());
      socket.once('close', () => out.destroy());
      out.once('connect', () => {
        socket.write(requestReply(REPLY.ok));
        socket.pipe(out).pipe(socket);
      });
    } catch {
      socket.destroy();
    }
  });

  const pool = new Pool({ min: 2, max: 4, spares: 1, opensPerHour: 40, random: () => 0 });
  pool.setCandidates(
    candidatesFrom(
      [
        relay('es-mad-wg-101', { socks_port: relayPort }),
        relay('es-mad-wg-102', { socks_port: relayPort }),
        relay('es-mad-wg-103', { socks_port: 1 })
      ],
      []
    )
  );
  const activate = (id: string) => {
    const exit = pool.exits.get(id) as Exit;
    exit.state = 'active';
    return exit;
  };

  const resolved: string[] = [];
  const tunnel = {
    socksAddress: async () => '127.0.0.1',
    resolve4: async (name: string) => {
      resolved.push(name);
      return RESOLVED;
    }
  } as unknown as Tunnel;

  const lines: Line[] = [];
  const proxy = new Proxy(pool, tunnel, BENCHMARK_PASSWORD, (event, fields) =>
    lines.push({ event, ...fields })
  );
  const server = proxy.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  t.after(() => {
    for (const socket of proxy.sockets) socket.destroy();
    server.close();
  });

  /** Speaks SOCKS5 as ViewTube's client does, and returns the reply codes it got. */
  const connect = async (
    user: string,
    { password = 'viewtube', host = 'rr1.googlevideo.com', command = 1, methods = [AUTH_USER] } = {}
  ) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => {});
    t.after(() => socket.destroy());
    const two = () =>
      readMessage(socket, data => (data.length < 2 ? undefined : { value: data[1], length: 2 }));
    socket.write(Buffer.from([5, methods.length, ...methods]));
    const method = await two();
    if (method !== AUTH_USER) return { socket, method };
    socket.write(
      Buffer.from([1, user.length, ...Buffer.from(user), password.length, ...Buffer.from(password)])
    );
    const auth = await two();
    if (auth !== 0) return { socket, method, auth };
    socket.write(
      Buffer.concat([Buffer.from([5, command, 0]), encodeAddress({ host, port: destination })])
    );
    const reply = await readMessage(socket, data =>
      data.length < 10 ? undefined : { value: data[1], length: 10 }
    );
    return { socket, method, auth, reply };
  };

  const echo = (socket: net.Socket, text: string) =>
    new Promise<string>(resolve => {
      socket.once('data', data => resolve(String(data)));
      socket.resume();
      socket.write(text);
    });

  return {
    pool,
    proxy,
    lines,
    activate,
    connect,
    echo,
    asked,
    resolved,
    upstreamSockets,
    destination
  };
};

test('a connection leaves through the exit named in the user name', async t => {
  const { activate, connect, echo, asked, proxy, destination } = await setup(t);
  const exit = activate('es-mad-101-v6');

  const { socket, reply } = await connect('es-mad-101-v6/abcDEF123_-x');
  assert.equal(reply, REPLY.ok);
  assert.deepEqual(asked, [{ host: 'rr1.googlevideo.com', port: destination }]);
  assert.equal(await echo(socket, 'hello'), 'hello');
  assert.equal(exit.openConnections, 1);
  assert.equal(exit.openedVideos, 1);
  assert.equal(exit.bytes, 5);

  socket.destroy();
  await until(() => proxy.sockets.size === 0);
  assert.equal(exit.openConnections, 0);
});

test('an exit over IPv4 gets the address, because its server would prefer IPv6', async t => {
  const { activate, connect, asked, resolved, destination } = await setup(t);
  activate('es-mad-101-v4');

  assert.equal((await connect('es-mad-101-v4/trace')).reply, REPLY.ok);
  assert.deepEqual(resolved, ['rr1.googlevideo.com']);
  assert.deepEqual(asked, [{ host: RESOLVED, port: destination }]);

  assert.equal((await connect('es-mad-101-v4/trace', { host: '127.0.0.1' })).reply, REPLY.ok);
  assert.equal(resolved.length, 1);
});

test('several connections of one video count as one opened video', async t => {
  const { activate, connect } = await setup(t);
  const exit = activate('es-mad-101-v6');
  await connect('es-mad-101-v6/trace-1');
  await connect('es-mad-101-v6/trace-1');
  await connect('es-mad-101-v6/trace-2');
  await connect('es-mad-101-v6/other');
  assert.equal(exit.openConnections, 4);
  assert.equal(exit.openedVideos, 2);
});

test('user names that name no exit in the pool are refused', async t => {
  const { activate, connect, asked } = await setup(t);
  activate('es-mad-101-v6');
  for (const user of [
    'xx-xxx-999-v6/trace',
    'es-mad-101-v6',
    'es-mad-101-v6/',
    'es-mad-101-v6/bad trace',
    '/trace',
    'viewtube'
  ]) {
    assert.equal((await connect(user)).auth, 1, user);
  }
  assert.equal(asked.length, 0);
});

test('an exit that has not passed is only for the benchmark', async t => {
  const { connect, pool } = await setup(t);
  assert.equal(pool.exits.get('es-mad-102-v6')?.state, 'candidate');
  assert.equal((await connect('es-mad-102-v6/check-1')).auth, 1);
  const benchmark = await connect('es-mad-102-v6/check-1', { password: BENCHMARK_PASSWORD });
  assert.equal(benchmark.reply, REPLY.ok);
});

test('exits that left the pool keep carrying connections', async t => {
  const { activate, connect } = await setup(t);
  const exit = activate('es-mad-101-v6');
  for (const state of ['checking', 'benched', 'spare'] as const) {
    exit.state = state;
    assert.equal((await connect('es-mad-101-v6/trace')).reply, REPLY.ok, state);
  }
});

test('clients without a user name, and commands other than connect, are refused', async t => {
  const { activate, connect, asked } = await setup(t);
  activate('es-mad-101-v6');
  assert.equal((await connect('es-mad-101-v6/trace', { methods: [0] })).method, 0xff);
  const bind = await connect('es-mad-101-v6/trace', { command: 2 });
  assert.equal(bind.reply, REPLY.commandUnsupported);
  assert.equal(asked.length, 0);
});

test('an exit whose server does not answer is reported as unreachable', async t => {
  const { activate, connect, proxy, lines } = await setup(t);
  const exit = activate('es-mad-103-v6');
  const { reply } = await connect('es-mad-103-v6/trace');
  assert.equal(reply, REPLY.hostUnreachable);
  await until(() => proxy.sockets.size === 0);
  assert.equal(exit.openConnections, 0);
  assert.equal(lines.at(-1)?.event, 'conn.close');
  assert.equal(lines.at(-1)?.outcome, 'connect-failed');
});

test('when either side closes, the other is closed too', async t => {
  const { activate, connect, echo, proxy, upstreamSockets } = await setup(t);
  const exit = activate('es-mad-101-v6');

  const fromClient = await connect('es-mad-101-v6/trace-1');
  await echo(fromClient.socket, 'x');
  fromClient.socket.destroy();
  await until(() => upstreamSockets[0].destroyed);

  const fromExit = await connect('es-mad-101-v6/trace-2');
  await echo(fromExit.socket, 'x');
  upstreamSockets[1].destroy();
  await until(() => fromExit.socket.destroyed || fromExit.socket.readableEnded);

  await until(() => proxy.sockets.size === 0);
  assert.equal(exit.openConnections, 0);
});

test('a client that reads slowly does not make the exit look slow', async t => {
  const { activate, connect } = await setup(t);
  const exit = activate('es-mad-101-v4');
  const { socket } = await connect('es-mad-101-v4/slowViewer');

  // More than the kernel's buffers on the way take, so the proxy has to wait for the client.
  const total = 40_000_000;
  socket.write(Buffer.alloc(total));
  let received = 0;
  // About 160 Mbit/s.
  while (received < total) {
    await new Promise(resolve => setTimeout(resolve, 25));
    received += (socket.read(500_000) ?? socket.read() ?? Buffer.alloc(0)).length;
  }

  // Nearly every chunk follows a pause and does not count. What counts is far above the client.
  assert.ok(exit.mbps === undefined || exit.mbps > 800, `${exit.mbps} Mbit/s`);
});
