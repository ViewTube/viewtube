import { useMessagesStore } from '~/store/messages';

export const useRequestErrorMessage = (error: Ref<unknown>, title: string, fallback: string) => {
  const messagesStore = useMessagesStore();

  watchImmediate(
    error,
    value => {
      if (!value) return;
      messagesStore.createMessage({
        type: 'error',
        title,
        ...describeApiError(value, fallback)
      });
    }
  );
};
