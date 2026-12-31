import type { ApiDto } from '@viewtube/shared';

type UserHistoryParams = {
  limit: number;
  currentPage: Ref<number>;
  searchTerm: Ref<string>;
};

export const useGetUserHistory = ({ searchTerm, limit, currentPage }: UserHistoryParams) => {
  const { apiUrl } = useApiUrl();
  const { vtFetch } = useVtFetch();

  return useLazyAsyncData<ApiDto<'HistoryResponseDto'>>('user/history', () =>
    vtFetch(`${apiUrl.value}user/history`, {
      query: {
        limit,
        start: (currentPage.value - 1) * limit,
        sort: 'DESC',
        filter: searchTerm.value
      }
    })
  );
};

export const useGetUserHistoryItem = (videoId: string) => {
  const { apiUrl } = useApiUrl();
  const { vtFetch } = useVtFetch();

  const urlPart = `user/history/${videoId}`;

  return useLazyAsyncData<{
    videoId: string;
    progressSeconds: number;
    lengthSeconds: number;
    lastVisit: Date;
  }>(urlPart, () => vtFetch(`${apiUrl.value}${urlPart}`));
};

export const useGetUserProfileDetails = () => {
  const { apiUrl } = useApiUrl();
  const { vtFetch } = useVtFetch();

  const urlPart = `user/profile/details`;

  return useLazyAsyncData<ApiDto<'UserprofileDetailsDto'>>(urlPart, () =>
    vtFetch(`${apiUrl.value}${urlPart}`)
  );
};

type UserSubscriptionsParams = {
  limit?: number | Ref<number>;
  currentPage?: number | Ref<number>;
};

export const useGetUserSubscriptions = (
  config: UserSubscriptionsParams = { limit: 20, currentPage: 1 }
) => {
  const { apiUrl } = useApiUrl();
  const { vtFetch } = useVtFetch();

  const url = computed(() => {
    const limit = unref(config.limit ?? 20);
    const start = (unref(config.currentPage ?? 1) - 1) * limit;
    return `${apiUrl.value}user/subscriptions/videos?limit=${limit}&start=${start}`;
  });

  return useLazyAsyncData<ApiDto<'SubscriptionFeedResponseDto'>>('user/subscriptions/videos', () =>
    vtFetch(url.value)
  );
};

type UserSubscriptionChannelsParams = {
  limit?: number | Ref<number>;
  currentPage?: number | Ref<number>;
  searchTerm?: Ref<string> | string;
};

export const useGetUserSubscriptionChannels = (
  config: UserSubscriptionChannelsParams = { limit: 20, currentPage: 1, searchTerm: '' }
) => {
  const { apiUrl } = useApiUrl();
  const { vtFetch } = useVtFetch();

  return useLazyAsyncData<ApiDto<'SubscribedChannelsResponseDto'>>(
    'user/subscriptions/channels',
    () => {
      const limit = unref(config.limit ?? 20);

      return vtFetch(`${apiUrl.value}user/subscriptions/channels`, {
        query: {
          limit,
          start: (unref(config.currentPage ?? 1) - 1) * limit,
          sort: 'author:1',
          filter: unref(config.searchTerm)
        }
      });
    }
  );
};
