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
 * The tier a frame belongs to: the smallest 16:9 box its long and short sides fit in.
 *
 * Neither dimension alone names the tier. A 1920-wide cinematic crop is 804 tall and still
 * 1080p; a 4:3 video is 640x480 at 480p and 480x360 at 360p, so reading the width merges
 * those two; a portrait 1080x1920 video is 1080p, not 1920p. Sizes beyond the ladder keep
 * their short side.
 */
export const normalizeHeight = (width: number, height: number): number => {
  if (!width || !height) return height;

  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const tier = TIERS.find(([tierHeight, tierWidth]) => long <= tierWidth && short <= tierHeight);
  return tier ? tier[0] : short;
};

/** Output preserved verbatim from the former utils/humanizeBitrate.ts. */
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
