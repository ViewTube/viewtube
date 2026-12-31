export default defineNuxtPlugin(({ ssrContext }) => {
  const nonce = useCspNonce();
  if (!nonce) return;

  ssrContext.head.hooks.hook('tags:afterResolve', ({ tags }) => {
    for (const tag of tags) {
      if (['script', 'style'].includes(tag.tag) || tag.props.rel === 'modulepreload') {
        tag.props.nonce = nonce;
      }
    }
  });
});
