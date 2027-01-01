const UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** `24h`, `5m`, `90s` or a number of milliseconds. */
export const parseDuration = (text: string): number => {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)?$/.exec(text.trim());
  if (!match) throw new Error(`not a duration: ${text}`);
  return Math.round(Number(match[1]) * UNITS[match[2] ?? 'ms']);
};

export const readConfig = (env: NodeJS.ProcessEnv) => ({
  host: env.MINTER_HOST ?? '0.0.0.0',
  port: Number(env.MINTER_PORT ?? 8080),
  browser: env.MINTER_BROWSER ?? '/usr/bin/chromium',
  proxy: env.MINTER_PROXY || undefined,
  pageMaxAgeMs: parseDuration(env.MINTER_PAGE_MAX_AGE ?? '24h'),
  mintTimeoutMs: parseDuration(env.MINTER_MINT_TIMEOUT ?? '10s'),
  logDir: env.LOG_DIR || undefined,
  logRetentionDays: Number(env.LOG_RETENTION_DAYS ?? 30)
});
