import vm from 'node:vm';
import path from 'path';
import type { Types } from 'youtubei.js';
import { Innertube, Log, Platform, UniversalCache } from 'youtubei.js';
import { egressConfigured, isKnownExit, pickExit } from '../playback/egress.client';
import { innertubeFetchThrough } from './innertubeFetch';

Log.setLevel(Log.Level.ERROR);

/**
 * youtubei.js has no JS evaluator; without one, deciphered URLs keep a scrambled `n` and get
 * a 403. `vm` keeps YouTube's script out of this module's scope, and `data.output` is a
 * function body, hence the IIFE.
 */
Platform.shim.eval = async (data: Types.BuildScriptResult) =>
  vm.runInNewContext(`(function(){${data.output}})()`, Object.create(null), { timeout: 5000 });

let cacheDirectory = './cache';
if (process.env.VIEWTUBE_DATA_DIRECTORY) {
  cacheDirectory = path.join(process.env.VIEWTUBE_DATA_DIRECTORY, 'cache');
}

const innertubeOptions: Types.InnerTubeConfig = {
  cache: new UniversalCache(true, cacheDirectory),
  enable_session_cache: false,
  lang: 'en'
};

if (process.env.VIEWTUBE_LOCATION) {
  innertubeOptions.location = process.env.VIEWTUBE_LOCATION;
}

if (process.env.VIEWTUBE_PO_TOKEN) {
  innertubeOptions.po_token = process.env.VIEWTUBE_PO_TOKEN;
}

if (process.env.VIEWTUBE_VISITOR_DATA) {
  innertubeOptions.visitor_data = process.env.VIEWTUBE_VISITOR_DATA;
}

const CLIENT_MAX_AGE_MS = 600000;
const DIRECT = '';

const clients = new Map<string, { client: Promise<Innertube>; createdAt: number }>();

const forgetUnknownExits = async () => {
  for (const exit of clients.keys()) {
    if (exit !== DIRECT && !(await isKnownExit(exit))) clients.delete(exit);
  }
};

/**
 * One client per exit, because a client is a visitor to YouTube and a visitor has one address.
 * Without an exit, the client of any active one, or the direct one if there is no egress.
 */
export const innertubeClient = async (exit?: string): Promise<Innertube> => {
  const key = exit ?? ((egressConfigured() && (await pickExit())) || DIRECT);

  let entry = clients.get(key);
  if (!entry || Date.now() - entry.createdAt > CLIENT_MAX_AGE_MS) {
    entry = {
      client: Innertube.create({
        ...innertubeOptions,
        fetch: innertubeFetchThrough(key || undefined) as unknown as typeof fetch
      }),
      createdAt: Date.now()
    };
    clients.set(key, entry);
    entry.client.catch(() => clients.delete(key));
    void forgetUnknownExits();
  }
  return entry.client;
};
