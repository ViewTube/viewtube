import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Relay } from './exits.ts';

const URL = 'https://api.mullvad.net/www/relays/wireguard/';
const FILE = 'relays.json';

export type RelayList = { relays: Relay[]; date: string };

export const fetchRelays = async (stateDir: string): Promise<RelayList> => {
  const response = await fetch(URL, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`relay list: HTTP ${response.status}`);
  const relays = (await response.json()) as Relay[];
  if (!Array.isArray(relays) || !relays.length) throw new Error('relay list is empty');
  const list = { relays, date: new Date().toISOString() };
  try {
    writeFileSync(path.join(stateDir, FILE), JSON.stringify(list));
  } catch {
    // Without a state directory the list is fetched again at the next start.
  }
  return list;
};

export const savedRelays = (stateDir: string): RelayList | undefined => {
  try {
    return JSON.parse(readFileSync(path.join(stateDir, FILE), 'utf8')) as RelayList;
  } catch {
    return undefined;
  }
};
