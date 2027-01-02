import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi } from '../src/api.ts';
import { MintError } from '../src/channel.ts';
import { assertInContract } from './contract.ts';

const EXPIRES_AT = new Date('2027-01-02T00:00:00.000Z');

const apiWith = (mint: (videoId: string, trace?: string) => Promise<string>, ready = true) => {
  const calls: Array<{ videoId: string; trace?: string }> = [];
  const api = createApi(
    {
      ready,
      mint: async (videoId, trace) => {
        calls.push({ videoId, trace });
        return { token: await mint(videoId, trace), expiresAt: EXPIRES_AT };
      }
    },
    '1.2.3'
  );
  return { api, calls };
};

test('the status says whether the minter can mint', async () => {
  for (const ready of [true, false]) {
    const { api } = apiWith(async () => 'token', ready);
    const answer = await api.inject('/v1/status');
    assert.equal(answer.statusCode, 200);
    assertInContract('get', '/v1/status', answer);
    assert.deepEqual(answer.json(), {
      ready,
      implementation: 'viewtube-minter',
      version: '1.2.3',
      capabilities: ['tokens']
    });
  }
});

test('a token comes with the time until which it is good', async () => {
  const { api, calls } = apiWith(async videoId => `token-for-${videoId}`);
  const answer = await api.inject({
    url: '/v1/tokens/is8UDe2PhKQ',
    headers: { 'x-viewtube-trace': 'abcDEF123_-x' }
  });
  assert.equal(answer.statusCode, 200);
  assertInContract('get', '/v1/tokens/{videoId}', answer);
  assert.deepEqual(answer.json(), {
    token: 'token-for-is8UDe2PhKQ',
    expiresAt: '2027-01-02T00:00:00.000Z'
  });
  assert.deepEqual(calls, [{ videoId: 'is8UDe2PhKQ', trace: 'abcDEF123_-x' }]);
});

test('the trace is optional and cut to 64 characters', async () => {
  const { api, calls } = apiWith(async () => 'token');
  await api.inject('/v1/tokens/is8UDe2PhKQ');
  await api.inject({
    url: '/v1/tokens/is8UDe2PhKQ',
    headers: { 'x-viewtube-trace': 'x'.repeat(200) }
  });
  assert.equal(calls[0].trace, undefined);
  assert.equal(calls[1].trace, 'x'.repeat(64));
});

test('a malformed video id never reaches the browser', async () => {
  const { api, calls } = apiWith(async () => 'token');
  for (const id of ['short', 'is8UDe2PhKQx', 'is8UDe2PhK%3F', 'is8UDe2PhK.']) {
    const answer = await api.inject(`/v1/tokens/${id}`);
    assert.equal(answer.statusCode, 400, id);
    assertInContract('get', '/v1/tokens/{videoId}', answer);
  }
  assert.equal(calls.length, 0);
});

test('a failed mint is a 503 that says when to ask again', async () => {
  const { api } = apiWith(async () => {
    throw new MintError('not ready');
  });
  const answer = await api.inject('/v1/tokens/is8UDe2PhKQ');
  assert.equal(answer.statusCode, 503);
  assertInContract('get', '/v1/tokens/{videoId}', answer);
  assert.equal(answer.headers['retry-after'], '5');
  assert.deepEqual(answer.json(), { message: 'not ready' });
});

test('other errors do not leak their message', async () => {
  const { api } = apiWith(async () => {
    throw new Error('secret detail');
  });
  const answer = await api.inject('/v1/tokens/is8UDe2PhKQ');
  assert.equal(answer.statusCode, 500);
  assert.deepEqual(answer.json(), { message: 'internal error' });
});

test('unknown paths and methods are answered in the same shape', async () => {
  const { api } = apiWith(async () => 'token');
  for (const request of [
    { method: 'GET', url: '/v2/status' },
    { method: 'GET', url: '/v1/tokens/is8UDe2PhKQ/more' },
    { method: 'POST', url: '/v1/status' }
  ] as const) {
    const answer = await api.inject(request);
    assert.equal(answer.statusCode, 404);
    assert.deepEqual(answer.json(), { message: 'not found' });
  }
});

test('it answers over a real socket', async t => {
  const { api } = apiWith(async () => 'token');
  t.after(() => api.close());
  const address = await api.listen({ port: 0, host: '127.0.0.1' });
  const response = await fetch(`${address}/v1/tokens/is8UDe2PhKQ`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual(await response.json(), {
    token: 'token',
    expiresAt: EXPIRES_AT.toISOString()
  });
});
