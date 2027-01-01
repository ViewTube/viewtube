import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';

type Fields = Record<string, unknown>;

const FILE = /^egress-(\d{4}-\d{2}-\d{2})\.jsonl$/;
const DAY_MS = 24 * 3600000;

if (config.logDir) mkdirSync(config.logDir, { recursive: true });

const write = (level: 'warn' | 'error' | undefined, event: string, fields: Fields) => {
  const ts = new Date().toISOString();
  const line = JSON.stringify({ ts, svc: 'egress', event, ...(level ? { level } : {}), ...fields });
  console.log(line);
  if (!config.logDir) return;
  try {
    appendFileSync(path.join(config.logDir, `egress-${ts.slice(0, 10)}.jsonl`), `${line}\n`);
  } catch {
    // A full or missing volume must not stop the proxy; stdout still has the line.
  }
};

export const log = (event: string, fields: Fields = {}) => write(undefined, event, fields);
export const warn = (event: string, fields: Fields = {}) => write('warn', event, fields);
export const logError = (event: string, fields: Fields = {}) => write('error', event, fields);

export const removeOldLogs = () => {
  if (!config.logDir) return;
  const oldest = Date.now() - config.logRetentionDays * DAY_MS;
  for (const name of readdirSync(config.logDir)) {
    const match = FILE.exec(name);
    if (match && Date.parse(match[1]) < oldest - DAY_MS)
      rmSync(path.join(config.logDir, name), { force: true });
  }
};

export const errorText = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : '';
  return `${message} ${cause}`.trim().slice(0, 200);
};
