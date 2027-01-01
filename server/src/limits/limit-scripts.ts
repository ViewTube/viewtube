import Redis, { type ClientContext, type Result } from 'ioredis';

/**
 * Counts in every window, or in none of them if one is full.
 * KEYS: one counter per window. ARGV: the amount, then `max` and `seconds` of each window.
 * Returns the number of the full window and the seconds until it ends, or zeros.
 */
const TAKE = `
local full, wait = 0, 0
for i, key in ipairs(KEYS) do
  if tonumber(redis.call('GET', key) or 0) + tonumber(ARGV[1]) > tonumber(ARGV[i * 2]) then
    local ttl = redis.call('TTL', key)
    if ttl < 0 then ttl = tonumber(ARGV[i * 2 + 1]) end
    if ttl >= wait then full, wait = i, ttl end
  end
end
if full > 0 then return {full, wait} end
for i, key in ipairs(KEYS) do
  if redis.call('INCRBY', key, ARGV[1]) == tonumber(ARGV[1]) then
    redis.call('EXPIRE', key, ARGV[i * 2 + 1])
  end
end
return {0, 0}`;

/**
 * KEYS: when the next turn would be without a burst. ARGV: now, interval, burst, longest wait.
 * Returns the milliseconds until this turn, or -1 if that is too long.
 */
const TAKE_TURN = `
local now, interval = tonumber(ARGV[1]), tonumber(ARGV[2])
local turn = math.max(tonumber(redis.call('GET', KEYS[1]) or 0), now)
local wait = math.max(0, turn - now - (tonumber(ARGV[3]) - 1) * interval)
if wait > tonumber(ARGV[4]) then return -1 end
redis.call('SET', KEYS[1], turn + interval, 'PX', turn + interval - now)
return wait`;

declare module 'ioredis' {
  interface RedisCommander<Context extends ClientContext> {
    takeLimit(
      windowCount: number,
      ...keysAndArgs: Array<string | number>
    ): Result<[full: number, seconds: number], Context>;
    takeTurn(
      key: string,
      now: number,
      interval: number,
      burst: number,
      longestWait: number
    ): Result<number, Context>;
  }
}

export const defineLimitScripts = (redis: Redis): void => {
  redis.defineCommand('takeLimit', { lua: TAKE });
  redis.defineCommand('takeTurn', { lua: TAKE_TURN, numberOfKeys: 1 });
};
