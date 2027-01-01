import type { LimitWindow } from '@viewtube/shared';
import { LimitKind } from './limit-kinds';

const COUNTED_THINGS: Record<LimitKind, string> = {
  videos: 'videos',
  dislikes: 'dislike counts',
  skipSegments: 'videos with SponsorBlock',
  searches: 'searches',
  lists: 'channel, playlist and comment requests',
  streamedBytes: 'bytes',
  suggestions: 'search suggestions',
  pages: 'pages',
  images: 'images',
  registrations: 'new accounts',
  subscriptions: 'new subscriptions',
  transfers: 'exports and uploads',
  other: 'requests',
  passwordChecks: 'password attempts'
};

const inWords = (seconds: number): string => {
  const [size, unit] =
    seconds > 5400 ? [3600, 'hour'] : seconds > 90 ? [60, 'minute'] : [1, 'second'];
  const count = Math.ceil(seconds / size);
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
};

const perWindow = (seconds: number): string =>
  ({ 60: 'a minute', 3600: 'an hour', 86400: 'a day' })[seconds] ?? `every ${inWords(seconds)}`;

export const limitMessage = (
  kind: LimitKind,
  { max, seconds }: LimitWindow,
  wait: number
): string => {
  const limit = `${max.toLocaleString('en-US')} ${COUNTED_THINGS[kind]} ${perWindow(seconds)}`;
  return `This server allows ${limit}. Try again in ${inWords(Math.max(wait, 1))}.`;
};
