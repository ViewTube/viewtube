import { isHostAllowed } from 'server/common/proxy-allowlist';

const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome and most Chromium browsers
  'jmt17.google.com', // Chrome Beta, Dev and Canary
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari
  'notify.windows.com', // Edge
  'push.helium.computer' // Helium
];

export const isPushServiceEndpoint = (endpoint: string): boolean => {
  const url = URL.parse(endpoint);
  return url?.protocol === 'https:' && isHostAllowed(url.hostname, PUSH_SERVICE_HOSTS);
};
