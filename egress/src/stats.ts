import type { Pool } from './pool.ts';

type Counters = { connections: number; videos: number; bytes: number };

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * Returns a function that gives the fields of one `egress.stats` line. Counters are per interval:
 * each call reports what was added since the one before.
 */
export const createStats = (pool: Pool) => {
  const previous = new Map<string, Counters>();
  return (now: number) => {
    let tunnelMbps = 0;
    const exits = [...pool.exits.values()]
      .filter(exit => exit.state !== 'candidate' || exit.openConnections || previous.has(exit.id))
      .map(exit => {
        const before = previous.get(exit.id) ?? { connections: 0, videos: 0, bytes: 0 };
        const mbps = exit.speed.mbps(now);
        tunnelMbps += mbps;
        previous.set(exit.id, {
          connections: exit.newConnections,
          videos: exit.openedVideos,
          bytes: exit.bytes
        });
        return {
          exit: exit.id,
          state: exit.state,
          openConnections: exit.openConnections,
          newConnections: exit.newConnections - before.connections,
          openedVideos: exit.openedVideos - before.videos,
          bytes: exit.bytes - before.bytes,
          mbps: round(mbps, 1),
          load: round(pool.load(exit, now), 2)
        };
      });
    for (const id of previous.keys()) {
      const exit = pool.exits.get(id);
      if (!exit || (exit.state === 'candidate' && !exit.openConnections)) previous.delete(id);
    }
    return {
      active: pool.inState('active').length,
      spares: pool.inState('spare').length,
      checking: pool.inState('checking').length,
      benched: pool.inState('benched').length,
      target: pool.target,
      tunnelMbps: round(tunnelMbps, 1),
      exits
    };
  };
};
