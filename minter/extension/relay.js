// The page world cannot reach extension APIs. It gets one end of a channel, once.
if (window === top) {
  const { port1, port2 } = new MessageChannel();
  const background = chrome.runtime.connect({ name: 'page' });
  port1.onmessage = ({ data }) => background.postMessage(data);
  background.onMessage.addListener(request => port1.postMessage(request));
  window.postMessage('vt-port', location.origin, [port2]);
}
