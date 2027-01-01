const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const GB = 1_000_000_000;

/** At most `max` within `seconds`. */
export interface LimitWindow {
  max: number;
  seconds: number;
}

interface VisitorLimit {
  guest: Array<LimitWindow>;
  account: Array<LimitWindow>;
}

const same = (windows: Array<LimitWindow>): VisitorLimit => ({ guest: windows, account: windows });

const videos: VisitorLimit = {
  guest: [
    { max: 20, seconds: 10 * MINUTE },
    { max: 40, seconds: HOUR },
    { max: 120, seconds: DAY }
  ],
  account: [
    { max: 30, seconds: 10 * MINUTE },
    { max: 60, seconds: HOUR },
    { max: 300, seconds: DAY }
  ]
};

/** What one visitor may use, multiplied by the limit level of the server. */
export const VISITOR_LIMITS = {
  videos,
  dislikes: videos,
  skipSegments: videos,
  searches: {
    guest: [
      { max: 8, seconds: MINUTE },
      { max: 40, seconds: HOUR },
      { max: 100, seconds: DAY }
    ],
    account: [
      { max: 10, seconds: MINUTE },
      { max: 100, seconds: HOUR },
      { max: 250, seconds: DAY }
    ]
  },
  lists: {
    guest: [
      { max: 25, seconds: MINUTE },
      { max: 120, seconds: HOUR },
      { max: 400, seconds: DAY }
    ],
    account: [
      { max: 30, seconds: MINUTE },
      { max: 200, seconds: HOUR },
      { max: 800, seconds: DAY }
    ]
  },
  streamedBytes: {
    guest: [
      { max: 8 * GB, seconds: HOUR },
      { max: 25 * GB, seconds: DAY }
    ],
    account: [
      { max: 15 * GB, seconds: HOUR },
      { max: 50 * GB, seconds: DAY }
    ]
  },
  suggestions: same([
    { max: 40, seconds: 10 },
    { max: 600, seconds: HOUR }
  ]),
  pages: same([
    { max: 25, seconds: MINUTE },
    { max: 120, seconds: HOUR }
  ]),
  images: same([
    { max: 400, seconds: MINUTE },
    { max: 4000, seconds: HOUR }
  ]),
  registrations: same([{ max: 3, seconds: DAY }]),
  subscriptions: same([{ max: 1000, seconds: DAY }]),
  transfers: same([{ max: 10, seconds: HOUR }]),
  other: same([{ max: 120, seconds: MINUTE }])
} satisfies Record<string, VisitorLimit>;

/** The multipliers an admin can choose from. 0 turns the limits off. */
export const LIMIT_LEVELS = [0, 1, 2, 5, 10];

export const DEFAULT_LIMIT_LEVEL = 5;

/** Tells visitors what the limits are for and what to do if they need more. */
export const LIMITS_HELP_URL = 'https://viewtube.wiki/features/limits';
