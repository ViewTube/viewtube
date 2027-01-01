import { VISITOR_LIMITS, type LimitWindow } from '@viewtube/shared';
import { Visitor } from './visitor';

export type LimitKind = keyof typeof VISITOR_LIMITS | 'passwordChecks';

const PASSWORD_CHECKS: Array<LimitWindow> = [
  { max: 5, seconds: 60 }, // 5 attempts per minute
  { max: 20, seconds: 3600 } // 20 attempts per hour
];

/** How long the same item is free after it was counted. */
export const ITEM_SECONDS = 3600;

export const windowsFor = (
  kind: LimitKind,
  { hasAccount }: Visitor,
  level: number
): Array<LimitWindow> => {
  if (kind === 'passwordChecks') return PASSWORD_CHECKS;
  if (!level) return [];

  return VISITOR_LIMITS[kind][hasAccount ? 'account' : 'guest'].map(({ max, seconds }) => ({
    max: max * level,
    seconds
  }));
};
