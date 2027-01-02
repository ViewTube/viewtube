import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

type Level = 'warn' | 'error';
export type Log = (event: string, fields?: Record<string, unknown>, level?: Level) => void;

const DAY_MS = 86_400_000;

/** `ts` comes first, so that sorting the lines of several services gives one timeline. */
export const formatLine = (
  svc: string,
  event: string,
  fields: Record<string, unknown> = {},
  level?: Level,
  now = new Date()
): string => JSON.stringify({ ts: now.toISOString(), svc, event, level, ...fields });

const removeOldFiles = (dir: string, svc: string, retentionDays: number, now: Date) => {
  const oldest = new Date(now.getTime() - retentionDays * DAY_MS).toISOString().slice(0, 10);
  for (const file of readdirSync(dir)) {
    const [, day] = new RegExp(`^${svc}-(\\d{4}-\\d{2}-\\d{2})\\.jsonl$`).exec(file) ?? [];
    if (day && day < oldest) rmSync(path.join(dir, file), { force: true });
  }
};

/** Writes to stdout and, with a directory, to one file per UTC day. */
export const createLog = (svc: string, dir: string | undefined, retentionDays: number): Log => {
  let fileDay = '';
  let directory = dir;
  return (event, fields, level) => {
    const now = new Date();
    const line = formatLine(svc, event, fields, level, now);
    console.log(line);
    if (!directory) return;
    try {
      const day = line.slice(7, 17);
      if (day !== fileDay) {
        mkdirSync(directory, { recursive: true });
        removeOldFiles(directory, svc, retentionDays, now);
        fileDay = day;
      }
      appendFileSync(path.join(directory, `${svc}-${day}.jsonl`), `${line}\n`);
    } catch (error) {
      directory = undefined;
      console.log(formatLine(svc, 'log.file-failed', { error: errorText(error) }, 'error'));
    }
  };
};

export const errorText = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : '';
  return `${message} ${cause}`.trim().slice(0, 200);
};
