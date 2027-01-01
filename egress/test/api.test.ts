import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi } from '../src/api.ts';
import type { Exit } from '../src/pool.ts';
import { assertInContract } from './contract.ts';
import { pass, poolOf } from './helpers.ts';

const NOW = Date.now();
type Line = { event: string } & Record<string, unknown>;
const REPORT = { kind: 'failed', videoId: 'is8UDe2PhKQ', trace: 'abcDEF123_-x' };

const setup = (ready = true) => {
  const pool = poolOf(6);
  const active = [pass(pool, NOW, 30), pass(pool, NOW, 20)];
  const spare = pass(pool, NOW, 10);
  const reported: Exit[] = [];
  const lines: Line[] = [];
  const api = createApi(pool, {
    log: (event, fields) => lines.push({ event, ...fields }),
    version: '1.2.3',
    ready: () => ready,
    proxyPort: 1080,
    onReport: exit => reported.push(exit)
  });
  const report = (id: string, payload: unknown = REPORT) =>
    api.inject({ method: 'POST', url: `/v1/exits/${id}/reports`, payload: payload as object });
  return { pool, active, spare, reported, lines, api, report };
};

test('the status names the proxy and says whether it can be used', async () => {
  for (const ready of [true, false]) {
    const answer = await setup(ready).api.inject('/v1/status');
    assert.equal(answer.statusCode, 200);
    assertInContract('get', '/v1/status', answer);
    assert.deepEqual(answer.json(), {
      ready,
      implementation: 'viewtube-egress',
      version: '1.2.3',
      capabilities: ['exits'],
      proxy: { protocol: 'socks5', port: 1080 }
    });
  }
});

test('the list has the exits in use, spares as checking, and no candidates', async () => {
  const { api, active, spare, pool } = setup();
  pool.noteConnection(active[0], 'trace-1', NOW);
  const answer = await api.inject('/v1/exits');
  assert.equal(answer.statusCode, 200);
  assertInContract('get', '/v1/exits', answer);
  assert.deepEqual(answer.json().exits, [
    { id: active[0].id, country: 'es', city: 'City', state: 'active', mbps: 30, load: 0.03 },
    { id: active[1].id, country: 'es', city: 'City', state: 'active', mbps: 20, load: 0 },
    { id: spare.id, country: 'es', city: 'City', state: 'checking', mbps: 10, load: 0 }
  ]);
});

test('a report takes the exit out of use and asks for a benchmark', async () => {
  const { report, active, reported, lines, api } = setup();
  const answer = await report(active[0].id);
  assert.equal(answer.statusCode, 202);
  assertInContract('post', '/v1/exits/{id}/reports', answer);
  assert.deepEqual(reported, [active[0]]);
  assert.deepEqual(lines, [{ event: 'exit.report', exit: active[0].id, ...REPORT }]);
  assert.equal(active[0].state, 'checking');
  const listed = (await api.inject('/v1/exits')).json().exits;
  assert.equal(listed.find((exit: Exit) => exit.id === active[0].id).state, 'checking');
});

test('an unplayable video is accepted, and says nothing about the exit', async () => {
  const { report, active, reported } = setup();
  const answer = await report(active[0].id, { ...REPORT, kind: 'unplayable' });
  assert.equal(answer.statusCode, 202);
  assert.equal(reported.length, 0);
  assert.equal(active[0].state, 'active');
});

test('reports about exits that are not listed are refused', async () => {
  const { report, pool, reported } = setup();
  const candidate = pool.inState('candidate')[0];
  for (const id of [candidate.id, 'xx-xxx-999-v4', 'not an exit', '..%2F..%2Fetc']) {
    const answer = await report(id);
    assert.equal(answer.statusCode, 404, id);
    assertInContract('post', '/v1/exits/{id}/reports', answer);
    assert.deepEqual(answer.json(), { message: 'unknown exit' });
  }
  assert.equal(reported.length, 0);
});

test('malformed reports are refused and change nothing', async () => {
  const { report, active, reported, api } = setup();
  const bad = [
    { ...REPORT, kind: 'annoying' },
    { kind: 'failed' },
    { ...REPORT, trace: 'x'.repeat(65) },
    { ...REPORT, videoId: { id: 7 } },
    []
  ];
  for (const payload of bad) {
    const answer = await report(active[0].id, payload);
    assert.equal(answer.statusCode, 400, JSON.stringify(payload));
    assertInContract('post', '/v1/exits/{id}/reports', answer);
  }
  const broken = await api.inject({
    method: 'POST',
    url: `/v1/exits/${active[0].id}/reports`,
    headers: { 'content-type': 'application/json' },
    payload: '{"kind":'
  });
  assert.equal(broken.statusCode, 400);
  assertInContract('post', '/v1/exits/{id}/reports', broken);
  assert.equal(reported.length, 0);
  assert.equal(active[0].state, 'active');
});

test('a body that is too long or not JSON is refused', async () => {
  const { report, active } = setup();
  const text = await report(active[0].id, 'failed');
  assert.equal(text.statusCode, 415);
  assert.equal(typeof text.json().message, 'string');

  const answer = await report(active[0].id, { ...REPORT, padding: 'x'.repeat(3000) });
  assert.equal(answer.statusCode, 413);
  assert.equal(typeof answer.json().message, 'string');
});

test('unknown paths and methods are answered in the same shape', async () => {
  const { api, active } = setup();
  for (const request of [
    { method: 'GET', url: '/v2/exits' },
    { method: 'GET', url: `/v1/exits/${active[0].id}/reports` },
    { method: 'DELETE', url: `/v1/exits/${active[0].id}` }
  ] as const) {
    const answer = await api.inject(request);
    assert.equal(answer.statusCode, 404);
    assert.deepEqual(answer.json(), { message: 'not found' });
  }
});

test('it answers over a real socket', async t => {
  const { api, active } = setup();
  t.after(() => api.close());
  const address = await api.listen({ port: 0, host: '127.0.0.1' });
  const response = await fetch(`${address}/v1/exits/${active[0].id}/reports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(REPORT)
  });
  assert.equal(response.status, 202);
  assert.equal(await response.text(), '');
});
