/**
 * In YouTube's own page: finds the minter its player uses and answers requests on one port.
 * Nothing is left on `window`, and the page never sees the message that carries the port.
 */
(() => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const FIND_LIMIT_MS = 60000;
  const NOT_READY_LIMIT_MS = 20000;

  /** By shape, because the name of the global is obfuscated. */
  const findHolder = () => {
    for (const key of Object.getOwnPropertyNames(window)) {
      try {
        // Reading any property of a cross-origin frame throws, not just reading the frame.
        if (window[key]?.bevasrs?.wpc) return window[key];
      } catch {
        // Not it.
      }
    }
    return undefined;
  };

  let client;
  const getClient = async () => {
    const deadline = performance.now() + FIND_LIMIT_MS;
    for (;;) {
      const holder = findHolder();
      if (holder) return holder.bevasrs.wpc();
      if (performance.now() > deadline) throw new Error('minter-missing');
      await sleep(250);
    }
  };

  const mintWith = async (kept, videoId) => {
    const deadline = performance.now() + NOT_READY_LIMIT_MS;
    for (;;) {
      try {
        return await kept.mws({ c: videoId, mc: false, me: false });
      } catch (error) {
        // It reports "not ready" until its attestation has finished.
        if (!String(error).includes('notready') || performance.now() > deadline) throw error;
        await sleep(250);
      }
    }
  };

  const mint = async videoId => {
    client ??= getClient();
    try {
      return await mintWith(await client, videoId);
    } catch (error) {
      client = undefined;
      if (String(error?.message) === 'minter-missing') throw error;
      client = getClient();
      return mintWith(await client, videoId);
    }
  };

  const onPort = event => {
    if (event.source !== window || event.data !== 'vt-port' || !event.ports[0]) return;
    event.stopImmediatePropagation();
    removeEventListener('message', onPort, true);
    const [port] = event.ports;
    port.onmessage = async ({ data: { id, videoId } }) => {
      const startedAt = performance.now();
      try {
        const token = await mint(videoId);
        if (typeof token !== 'string' || !token) throw new Error('no token');
        port.postMessage({ id, token, ms: performance.now() - startedAt });
      } catch (error) {
        const message = String(error?.message ?? error).slice(0, 300);
        port.postMessage({ id, error: message, ms: performance.now() - startedAt });
      }
    };
    port.postMessage({ page: { loadedAt: Math.round(performance.timeOrigin) } });
  };
  addEventListener('message', onPort, true);
})();
