import type { AdapterContext, PlayerAdapter } from '../types';

export const createNoopAdapter = async (_ctx: AdapterContext): Promise<PlayerAdapter> => ({
  async load() {},
  play: () => {},
  pause: () => {},
  stop: () => {},
  seekTo: () => {},
  setVolume: () => {},
  setMuted: () => {},
  setPlaybackRate: () => {},
  setLanguage: () => {},
  setVideoQuality: () => {},
  destroy: () => {}
});
