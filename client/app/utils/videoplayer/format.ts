/** YouTube's quality tiers as [height, width] of the 16:9 frame each one names. */
const TIERS: ReadonlyArray<readonly [height: number, width: number]> = [
  [144, 256],
  [240, 426],
  [360, 640],
  [480, 854],
  [720, 1280],
  [1080, 1920],
  [1440, 2560],
  [2160, 3840],
  [4320, 7680]
];

/**
 * The tier a frame belongs to: the smallest 16:9 box its long and short sides fit in. A
 * 1920x804 crop is 1080p, 640x480 is 480p and a portrait 1080x1920 video is 1080p.
 */
export const normalizeHeight = (width: number, height: number): number => {
  if (!width || !height) return height;

  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const tier = TIERS.find(([tierHeight, tierWidth]) => long <= tierWidth && short <= tierHeight);
  return tier ? tier[0] : short;
};

export const humanizeBitrate = (bitrate: number): string => {
  if (bitrate < 1000) {
    return `${bitrate} bps`;
  }
  if (bitrate < 1000000) {
    return `${Math.round(bitrate / 1000)} kbps`;
  }
  return `${Math.round(bitrate / 1000000)} mbps`;
};

export const formatVideoQualityLabel = (opts: {
  width: number;
  height: number;
  frameRate: number;
  bitrate: number;
}): string => {
  const height = normalizeHeight(opts.width, opts.height);
  const frameRateLabel = opts.frameRate > 30 ? opts.frameRate : '';
  return `${height}p${frameRateLabel} · ${humanizeBitrate(opts.bitrate)}`;
};
