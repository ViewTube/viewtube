/**
 * Holds the socket to the daemon and one YouTube home tab. Requests from the daemon go to the
 * tab, and its answers go back. A socket message at least every 30s keeps this worker alive.
 */
const DAEMON = 'ws://127.0.0.1:8790'; // Also in src/channel.ts.
const HOME = 'https://www.youtube.com/';
const PING_MS = 20000;
const WARM_UP = 'warm-up';
const WARM_UP_RETRY_MS = 2000;
const REOPEN_AFTER_MS = 5000;
// Tokens are minted locally, so which id the first one is for does not matter.
const WARM_UP_VIDEO = 'AAAAAAAAAAA';
const bootedAt = Date.now();

let socket;
let retry = 0;
let count = 0;
let current; // The page that answers mint requests.
let recycleReason;
const pages = new Map(); // tab id -> { port, tabId, id, loadedAt, closing }

const tell = message => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};

const openFirstTab = async () => {
  // A restarted worker has lost its ports to the old pages, so they go.
  const old = await chrome.tabs.query({ url: `${HOME}*` });
  await chrome.tabs.create({ url: HOME });
  await chrome.tabs.remove(old.map(tab => tab.id));
};

const close = (page, reason) => {
  page.closing = reason;
  chrome.tabs.remove(page.tabId).catch(() => {});
};

/** The new tab takes over once its minter has answered; until then the old one keeps serving. */
const recycle = reason => {
  for (const page of pages.values()) if (page !== current) close(page, 'superseded');
  recycleReason = reason;
  chrome.tabs.create({ url: HOME });
};

const becomeCurrent = page => {
  const previous = current;
  current = page;
  tell({
    type: 'page-ready',
    page: page.id,
    msToReady: Date.now() - page.loadedAt,
    previous: previous?.id
  });
  if (previous) close(previous, recycleReason ?? 'replaced');
  recycleReason = undefined;
};

const connect = () => {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const opened = new WebSocket(DAEMON);
  socket = opened;
  opened.onopen = () => {
    retry = 0;
    tell({ type: 'hello', workerAge: Date.now() - bootedAt, page: current?.id });
  };
  opened.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'recycle') return recycle(message.reason);
    if (message.type !== 'mint') return;
    if (current) current.port.postMessage({ id: message.id, videoId: message.videoId });
    else tell({ type: 'minted', id: message.id, error: 'no page' });
  };
  opened.onclose = () => {
    if (socket !== opened) return;
    socket = undefined;
    setTimeout(connect, Math.min(500 * 2 ** retry++, 15000));
  };
};

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'page') return;
  const tabId = port.sender.tab.id;
  let page;
  const warmUp = () => port.postMessage({ id: WARM_UP, videoId: WARM_UP_VIDEO });

  port.onMessage.addListener(message => {
    if (message.page) {
      page = { port, tabId, id: `${bootedAt.toString(36)}-${++count}`, ...message.page };
      pages.set(tabId, page);
      tell({ type: 'page-open', page: page.id, loadedAt: page.loadedAt });
      warmUp();
    } else if (message.id !== WARM_UP) {
      tell({ type: 'minted', page: page.id, ...message });
    } else if (message.token) {
      becomeCurrent(page);
    } else {
      // A rename in YouTube's code looks like this, and neither a new tab nor a restart helps.
      if (message.error === 'minter-missing')
        tell({ type: 'minter-missing', page: page.id, msWaited: Date.now() - page.loadedAt });
      setTimeout(() => pages.get(tabId) === page && warmUp(), WARM_UP_RETRY_MS);
    }
  });

  port.onDisconnect.addListener(() => {
    if (!page || pages.get(tabId) !== page) return;
    pages.delete(tabId);
    tell({ type: 'page-closed', page: page.id, reason: page.closing ?? 'gone' });
    if (current !== page) return;
    current = undefined;
    // A page that reloaded itself connects again; a crashed or closed one does not.
    setTimeout(() => pages.size === 0 && chrome.tabs.create({ url: HOME }), REOPEN_AFTER_MS);
  });
});

chrome.webRequest.onCompleted.addListener(
  ({ url, statusCode, tabId, method }) => {
    const page = pages.get(tabId);
    if (!page) return;
    const { hostname, pathname } = new URL(url);
    tell({
      type: 'request',
      page: page.id,
      host: hostname,
      path: pathname.slice(0, 120),
      method,
      status: statusCode
    });
  },
  { urls: ['https://*.youtube.com/*', 'https://*.google.com/*', 'https://*.googlevideo.com/*'] }
);

setInterval(() => {
  connect();
  tell({ type: 'ping' });
}, PING_MS);
// Brings the worker back if Chrome stops it anyway.
chrome.alarms.create('wake', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);

connect();
openFirstTab();
