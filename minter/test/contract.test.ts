import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDuration } from '../src/config.ts';
import { expiresAt, isAttestation, VIDEO_ID } from '../src/contract.ts';
import { formatLine } from '../src/log.ts';
import { refusedZone } from '../src/timezone.ts';

const HOUR = 3_600_000;

test('a token expires 24 hours after the last attestation, less the margin', () => {
  const loadedAt = Date.UTC(2027, 0, 1, 0, 0);
  assert.equal(expiresAt({ loadedAt }).getTime(), loadedAt + 23.5 * HOUR);
  const lastAttestationAt = loadedAt + 6 * HOUR;
  assert.equal(
    expiresAt({ loadedAt, lastAttestationAt }).getTime(),
    lastAttestationAt + 23.5 * HOUR
  );
});

test('only the attestation request counts as a renewal', () => {
  assert.ok(isAttestation('/youtubei/v1/att/get'));
  assert.ok(!isAttestation('/youtubei/v1/att/log'));
});

test('video ids', () => {
  assert.ok(VIDEO_ID.test('is8UDe2PhKQ'));
  assert.ok(VIDEO_ID.test('a-b_c-d_e-f'));
  for (const bad of ['', 'short', 'is8UDe2PhKQx', 'is8UDe2PhK!', '../status..'])
    assert.ok(!VIDEO_ID.test(bad), bad);
});

test('durations', () => {
  assert.equal(parseDuration('24h'), 24 * HOUR);
  assert.equal(parseDuration('5m'), 300_000);
  assert.equal(parseDuration('1500'), 1500);
  assert.throws(() => parseDuration('soon'));
});

test('zones the clock calls GMT or UTC are refused, also if only in winter', () => {
  const zone = (timeZone: string) => (date: Date) =>
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'long' })
      .formatToParts(date)
      .find(part => part.type === 'timeZoneName')!.value;
  const summer = new Date(Date.UTC(2027, 6, 1));
  const winter = new Date(Date.UTC(2027, 0, 1));
  for (const now of [summer, winter]) {
    assert.equal(refusedZone(now, zone('UTC')), 'Coordinated Universal Time');
    assert.equal(refusedZone(now, zone('Europe/London')), 'Greenwich Mean Time');
    assert.equal(refusedZone(now, zone('Atlantic/Reykjavik')), 'Greenwich Mean Time');
    assert.equal(refusedZone(now, zone('Europe/Zurich')), undefined);
    assert.equal(refusedZone(now, zone('Europe/Lisbon')), undefined);
    assert.equal(refusedZone(now, zone('Asia/Tokyo')), undefined);
  }
});

test('log lines start with ts, svc and event, and have a level only when given', () => {
  const now = new Date('2027-01-01T12:00:00.123Z');
  const line = formatLine(
    'minter',
    'token.mint',
    { videoId: 'is8UDe2PhKQ', ms: 3 },
    undefined,
    now
  );
  assert.equal(
    line,
    '{"ts":"2027-01-01T12:00:00.123Z","svc":"minter","event":"token.mint","videoId":"is8UDe2PhKQ","ms":3}'
  );
  const warning = JSON.parse(formatLine('minter', 'chrome.restart', {}, 'warn', now));
  assert.deepEqual(Object.keys(warning), ['ts', 'svc', 'event', 'level']);
});
