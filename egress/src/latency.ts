import net from 'node:net';
import type { Relay } from './exits.ts';

/** Time to open a TCP connection in ms, or nothing if it does not open in time. */
export const connectMs = (host: string, port: number, timeoutMs: number) =>
  new Promise<number | undefined>(resolve => {
    const startedAt = performance.now();
    const socket = net.connect({ host, port });
    const done = (ms?: number) => {
      socket.destroy();
      resolve(ms);
    };
    socket.setTimeout(timeoutMs, () => done());
    socket.once('error', () => done());
    socket.once('connect', () => done(Math.round((performance.now() - startedAt) * 10) / 10));
  });

/** Measures every name once, a few at a time. */
export const survey = async (
  names: string[],
  measure: (name: string) => Promise<number | undefined>,
  atOnce: number
) => {
  const results = new Map<string, number | undefined>();
  const queue = [...new Set(names)];
  const worker = async () => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift())
      results.set(name, await measure(name));
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return results;
};

/**
 * Other entry servers worth measuring: those in the current one's city first, then the rest of its
 * country, and Mullvad's own servers before rented ones. Any country only if its own has no other.
 */
export const entryChoices = (
  relays: Relay[],
  current: Relay | undefined,
  limit: number,
  random: () => number = Math.random
) => {
  const others = relays.filter(relay => relay.active && relay.hostname !== current?.hostname);
  const near = others.filter(relay => relay.country_code === current?.country_code);
  const rank = (relay: Relay) =>
    (relay.city_name === current?.city_name ? 2 : 0) + (relay.owned ? 1 : 0) + random() * 0.5;
  return (near.length ? near : others)
    .map(relay => ({ relay, rank: rank(relay) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ relay }) => relay);
};
