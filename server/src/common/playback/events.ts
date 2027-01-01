import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const directory =
  process.env.VIEWTUBE_EVENT_LOG_DIRECTORY ??
  path.join(process.env.VIEWTUBE_BASE_DIR ?? '.', 'logs');
const retentionDays = Number(process.env.VIEWTUBE_EVENT_LOG_RETENTION_DAYS) || 30;
const enabled = () => !!(process.env.VIEWTUBE_MINTER_URL || process.env.VIEWTUBE_EGRESS_URL);

let stream: fs.WriteStream | undefined;
let streamDay: string | undefined;

const removeOldFiles = () => {
  const oldest = new Date(Date.now() - retentionDays * 86400000).toISOString().slice(0, 10);
  for (const file of fs.readdirSync(directory)) {
    const day = /^viewtube-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(file)?.[1];
    if (day && day < oldest) fs.rmSync(path.join(directory, file), { force: true });
  }
};

const streamFor = (day: string): fs.WriteStream => {
  if (stream && streamDay === day) return stream;
  stream?.end();
  fs.mkdirSync(directory, { recursive: true });
  removeOldFiles();
  streamDay = day;
  stream = fs.createWriteStream(path.join(directory, `viewtube-${day}.jsonl`), { flags: 'a' });
  // A full disk must not take playback down with it.
  stream.on('error', () => {});
  return stream;
};

/**
 * One JSON line in the format the minter and the egress write too, so the three files sort into
 * one timeline. Must never carry anything about the viewer, see README.md.
 */
export const logEvent = (
  event: string,
  fields: Record<string, unknown> = {},
  level?: 'warn' | 'error'
): void => {
  if (!enabled()) return;
  const ts = new Date().toISOString();
  const line = JSON.stringify({ ts, svc: 'viewtube', event, ...(level && { level }), ...fields });
  process.stdout.write(`${line}\n`);
  try {
    streamFor(ts.slice(0, 10)).write(`${line}\n`);
  } catch {
    // See above.
  }
};

/** Tokens are never logged in full. */
export const tokenHash = (token: string): string =>
  createHash('sha256').update(token).digest('hex').slice(0, 12);
