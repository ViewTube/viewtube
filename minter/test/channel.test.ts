import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { WebSocket } from 'ws';
import { Channel, MintError } from '../src/channel.ts';

type Line = { event: string; level?: string } & Record<string, unknown>;
type Message = Record<string, unknown>;

const HOUR = 3_600_000;
const EXTENSION = 'chrome-extension://abcdefghijklmnop';

/** A channel on a free port, and what stands in for the extension in the browser. */
const setup = async (t: TestContext, mintTimeoutMs = 1000) => {
  const lines: Line[] = [];
  const channel = new Channel(
    (event, fields, level) => lines.push({ event, level, ...fields }),
    mintTimeoutMs
  );
  const server = channel.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const sockets: WebSocket[] = [];
  t.after(() => {
    for (const socket of sockets) socket.terminate();
    server.close();
  });

  const connect = async (origin = EXTENSION) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin });
    sockets.push(socket);
    const received: Message[] = [];
    const waiting: Array<(message: Message) => void> = [];
    socket.on('message', data => {
      const message = JSON.parse(String(data));
      const next = waiting.shift();
      if (next) next(message);
      else received.push(message);
    });
    socket.on('error', () => {});
    const closed = new Promise<void>(resolve => socket.once('close', () => resolve()));
    await Promise.race([new Promise(resolve => socket.once('open', resolve)), closed]);
    return {
      socket,
      closed,
      /** The pong comes after the channel has handled the message, since frames keep their order. */
      send: async (message: Message) => {
        socket.send(JSON.stringify(message));
        const handled = new Promise(resolve => socket.once('pong', resolve));
        socket.ping();
        await handled;
      },
      next: () =>
        new Promise<Message>(resolve => {
          const message = received.shift();
          if (message) resolve(message);
          else waiting.push(resolve);
        })
    };
  };

  return { channel, lines, connect };
};

const until = async (condition: () => boolean) => {
  for (let tries = 0; tries < 200 && !condition(); tries++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.ok(condition(), 'condition not met in time');
};

const withPage = async (t: TestContext, loadedAt = Date.now(), mintTimeoutMs?: number) => {
  const all = await setup(t, mintTimeoutMs);
  const extension = await all.connect();
  await extension.send({ type: 'hello' });
  await extension.send({ type: 'page-open', page: 'p1', loadedAt });
  await extension.send({ type: 'page-ready', page: 'p1', msToReady: 1200 });
  return { ...all, extension };
};

test('only the extension may connect', async t => {
  const { channel, connect } = await setup(t);
  const stranger = await connect('https://www.youtube.com');
  await stranger.closed;
  assert.equal(channel.ready, false);
  assert.ok(channel.socketMissingSince);
});

test('it is ready once the extension has a page that can mint', async t => {
  const { channel, connect, lines } = await setup(t);
  await assert.rejects(channel.mint('is8UDe2PhKQ'), new MintError('not ready'));

  const extension = await connect();
  await until(() => channel.socketMissingSince === undefined);
  assert.equal(channel.ready, false);
  await extension.send({ type: 'page-open', page: 'p1', loadedAt: Date.now() });
  assert.equal(channel.ready, false);
  await extension.send({ type: 'page-ready', page: 'p1', msToReady: 1200 });
  assert.equal(channel.ready, true);
  assert.equal(channel.pageMissingSince, undefined);
  assert.deepEqual(
    lines.map(line => line.event),
    ['token.mint', 'extension.connect', 'page.open', 'page.ready']
  );
  assert.equal(lines[0].outcome, 'notready');
});

test('a mint goes to the page and comes back with the token', async t => {
  const loadedAt = Date.now() - HOUR;
  const { channel, extension, lines } = await withPage(t, loadedAt);

  const minting = channel.mint('is8UDe2PhKQ', 'trace-1');
  const asked = await extension.next();
  assert.equal(asked.type, 'mint');
  assert.equal(asked.videoId, 'is8UDe2PhKQ');
  await extension.send({ type: 'minted', id: asked.id, token: 'the-token', ms: 3.14159 });

  const minted = await minting;
  assert.equal(minted.token, 'the-token');
  assert.equal(minted.expiresAt.getTime(), loadedAt + 23.5 * HOUR);

  const line = lines.at(-1)!;
  assert.equal(line.event, 'token.mint');
  assert.equal(line.outcome, 'ok');
  assert.equal(line.trace, 'trace-1');
  assert.equal(line.page, 'p1');
  assert.equal(line.mintMs, 3.14);
  assert.match(String(line.tokenHash), /^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(lines).includes('the-token'), 'the token itself is never logged');
  assert.equal(channel.mints, 1);
  assert.equal(channel.errors, 0);
});

test('mints at the same time get their own answers', async t => {
  const { channel, extension } = await withPage(t);
  const first = channel.mint('aaaaaaaaaaa');
  const second = channel.mint('bbbbbbbbbbb');
  const asked = [await extension.next(), await extension.next()];
  for (const ask of asked.reverse()) {
    await extension.send({ type: 'minted', id: ask.id, token: `token-${ask.videoId}` });
  }
  assert.equal((await first).token, 'token-aaaaaaaaaaa');
  assert.equal((await second).token, 'token-bbbbbbbbbbb');
});

test('a renewed attestation moves the expiry, other requests do not', async t => {
  const loadedAt = Date.now() - 7 * HOUR;
  const { channel, extension } = await withPage(t, loadedAt);
  const mint = async () => {
    const minting = channel.mint('is8UDe2PhKQ');
    const asked = await extension.next();
    await extension.send({ type: 'minted', id: asked.id, token: 'token' });
    return (await minting).expiresAt.getTime();
  };
  const request = { type: 'request', page: 'p1', host: 'www.youtube.com', method: 'POST' };

  await extension.send({ ...request, path: '/youtubei/v1/att/get', status: 403 });
  await extension.send({ ...request, path: '/youtubei/v1/player', status: 200 });
  assert.equal(await mint(), loadedAt + 23.5 * HOUR);

  const before = Date.now();
  await extension.send({ ...request, path: '/youtubei/v1/att/get', status: 200 });
  const expires = await mint();
  assert.ok(expires >= before + 23.5 * HOUR && expires <= Date.now() + 23.5 * HOUR);
});

test('a mint the page fails is an error, and counts towards a restart', async t => {
  const { channel, extension, lines } = await withPage(t);
  for (const error of ['boom', 'boom again']) {
    const failing = assert.rejects(channel.mint('is8UDe2PhKQ'), new MintError(error));
    const asked = await extension.next();
    await extension.send({ type: 'minted', id: asked.id, error });
    await failing;
  }
  assert.equal(channel.failuresInARow, 2);
  assert.equal(lines.at(-1)!.outcome, 'error');
  assert.equal(lines.at(-1)!.level, 'warn');

  const minting = channel.mint('is8UDe2PhKQ');
  const asked = await extension.next();
  await extension.send({ type: 'minted', id: asked.id, token: 'token' });
  await minting;
  assert.equal(channel.failuresInARow, 0);
});

test('a page that is not ready yet does not count as a failure', async t => {
  const { channel, extension, lines } = await withPage(t);
  const failing = assert.rejects(channel.mint('is8UDe2PhKQ'), MintError);
  const asked = await extension.next();
  await extension.send({ type: 'minted', id: asked.id, error: 'notready' });
  await failing;
  assert.equal(channel.failuresInARow, 0);
  assert.equal(lines.at(-1)!.outcome, 'notready');
});

test('a mint without an answer times out', async t => {
  const { channel, extension } = await withPage(t, Date.now(), 50);
  const failing = assert.rejects(channel.mint('is8UDe2PhKQ'), new MintError('timeout'));
  await extension.next();
  await failing;
  assert.equal(channel.failuresInARow, 1);
});

test('a new page takes over, and the old one closing changes nothing', async t => {
  const { channel, extension, lines } = await withPage(t);
  channel.recycle('max-age');
  assert.deepEqual(await extension.next(), { type: 'recycle', reason: 'max-age' });

  await extension.send({ type: 'page-open', page: 'p2', loadedAt: Date.now() });
  assert.equal(channel.page?.id, 'p1');
  await extension.send({ type: 'page-ready', page: 'p2', msToReady: 900 });
  assert.equal(channel.page?.id, 'p2');
  const recycled = lines.find(line => line.event === 'page.recycle');
  assert.equal(recycled?.page, 'p1');
  assert.equal(recycled?.next, 'p2');

  await extension.send({ type: 'page-closed', page: 'p1', reason: 'recycled' });
  assert.equal(channel.ready, true);
});

test('without its page the channel is not ready', async t => {
  const { channel, extension } = await withPage(t);
  await extension.send({ type: 'page-closed', page: 'p1', reason: 'crashed' });
  assert.equal(channel.ready, false);
  assert.ok(channel.pageMissingSince);
});

test('a restarted extension worker has lost its page', async t => {
  const { channel, extension, lines } = await withPage(t);
  await extension.send({ type: 'hello' });
  assert.equal(channel.ready, false);
  assert.equal(lines.at(-1)!.reason, 'worker-restarted');
});

test('a lost extension is noticed', async t => {
  const { channel, extension, lines } = await withPage(t);
  extension.socket.close();
  await until(() => channel.socketMissingSince !== undefined);
  assert.equal(channel.ready, false);
  assert.equal(lines.at(-1)!.event, 'extension.disconnect');
});

test('a new browser ends the mints that wait for the old one', async t => {
  const { channel, extension } = await withPage(t);
  const failing = assert.rejects(channel.mint('is8UDe2PhKQ'), new MintError('browser restarted'));
  await extension.next();
  channel.reset();
  await failing;
  assert.equal(channel.ready, false);
  assert.equal(channel.failuresInARow, 1);
});

test('a message that is not JSON is ignored', async t => {
  const { channel, extension } = await withPage(t);
  extension.socket.send('{"type":');
  await extension.send({ type: 'ping' });
  assert.equal(channel.ready, true);
});
