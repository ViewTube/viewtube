import { CSP_NONCE_HEADER } from '@viewtube/shared';

export default defineNuxtPlugin(({ ssrContext }) => {
  const nonce = ssrContext.event.node.req.headers[CSP_NONCE_HEADER];
  if (typeof nonce !== 'string') return;

  ssrContext.head.hooks.hook('tags:afterResolve', ({ tags }) => {
    for (const tag of tags) {
      if (tag.tag === 'script') tag.props.nonce = nonce;
    }
  });
});
