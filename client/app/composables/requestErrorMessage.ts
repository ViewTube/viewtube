import { useMessagesStore } from '~/store/messages';

/** Shows why a request failed, also if that happened while the server rendered the page. */
export const useRequestErrorMessage = (error: Ref<unknown>, title: string, fallback: string) => {
  const messagesStore = useMessagesStore();

  watch(
    error,
    value => {
      if (!value) return;
      messagesStore.createMessage({
        type: 'error',
        title,
        ...describeApiError(value, fallback)
      });
    },
    { immediate: true }
  );
};
