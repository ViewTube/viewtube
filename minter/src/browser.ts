import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const DISPLAY = ':97';
const DISPLAY_SOCKET = `/tmp/.X11-unix/X${DISPLAY.slice(1)}`;
const DISPLAY_LIMIT_MS = 10_000;
const KILL_AFTER_MS = 3000;

export const startXvfb = (): ChildProcess =>
  spawn('Xvfb', [DISPLAY, '-screen', '0', '1280x900x24', '-nolisten', 'tcp'], { stdio: 'ignore' });

/** Resolves once Xvfb accepts connections. A browser started before that exits at once. */
export const displayReady = async (): Promise<void> => {
  const deadline = Date.now() + DISPLAY_LIMIT_MS;
  while (!existsSync(DISPLAY_SOCKET)) {
    if (Date.now() > deadline)
      throw new Error(`no display ${DISPLAY} after ${DISPLAY_LIMIT_MS} ms`);
    await sleep(50);
  }
};

export const browserVersion = (binary: string): string => {
  try {
    return execFileSync(binary, ['--version'], { encoding: 'utf8', timeout: 20000 }).trim();
  } catch {
    return 'unknown';
  }
};

/**
 * Only these flags. YouTube refuses the tokens of a browser started with `--enable-automation`
 * (so puppeteer and playwright as they come), with `--headless`, or with another user agent. It
 * does so without any error: the page mints as usual and the videos stop after a minute.
 */
export const browserFlags = (profile: string, extension: string, proxy?: string): string[] => [
  '--no-sandbox',
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  '--window-size=1280,900',
  `--load-extension=${extension}`,
  ...(proxy ? [`--proxy-server=${proxy}`] : [])
];

export type Browser = { child: ChildProcess; flags: string[]; stop: () => void };

/** Every start gets a profile of its own, which goes when the browser exits. */
export const launchBrowser = (binary: string, extension: string, proxy?: string): Browser => {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'vt-minter-'));
  const flags = browserFlags(profile, extension, proxy);
  const child = spawn(binary, [...flags, 'about:blank'], {
    stdio: 'ignore',
    env: { ...process.env, DISPLAY },
    // A group of its own, so that stopping it takes the renderers along.
    detached: true
  });
  const signal = (name: NodeJS.Signals) => {
    try {
      if (child.pid) process.kill(-child.pid, name);
    } catch {
      // Already gone.
    }
  };
  child.once('exit', () => {
    signal('SIGKILL');
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });
  child.once('error', () => rmSync(profile, { recursive: true, force: true }));
  const stop = () => {
    signal('SIGTERM');
    setTimeout(() => child.exitCode === null && signal('SIGKILL'), KILL_AFTER_MS).unref();
  };
  return { child, flags, stop };
};

/** Proportional set size of the browser and everything it started, in MB. */
export const memoryMb = (pid: number): number | undefined => {
  try {
    const children = new Map<number, number[]>();
    for (const entry of readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
        const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
        children.set(parent, [...(children.get(parent) ?? []), Number(entry)]);
      } catch {
        // Exited meanwhile.
      }
    }
    let kb = 0;
    const queue = [pid];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      queue.push(...(children.get(next) ?? []));
      try {
        const rollup = readFileSync(`/proc/${next}/smaps_rollup`, 'utf8');
        kb += Number(/^Pss:\s+(\d+)/m.exec(rollup)?.[1] ?? 0);
      } catch {
        // Exited meanwhile.
      }
    }
    return Math.round(kb / 1024);
  } catch {
    return undefined;
  }
};
