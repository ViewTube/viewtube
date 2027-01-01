import crypto from 'node:crypto';
import { LimitKind } from './limit-kinds';
import { Visitor } from './visitor';

/** Keeps addresses and watched videos out of the database. */
const hash = (value: string): string =>
  crypto
    .createHmac('sha256', process.env.VIEWTUBE_GENERATED_LIMITS_SECRET)
    .update(value)
    .digest('base64url')
    .slice(0, 22);

export const windowKey = (kind: LimitKind, visitor: Visitor, seconds: number): string =>
  `limits:${kind}:${hash(visitor.id)}:${seconds}`;

export const itemKey = (kind: LimitKind, visitor: Visitor, item: string): string =>
  `limits:${kind}:${hash(visitor.id)}:${hash(item)}`;
