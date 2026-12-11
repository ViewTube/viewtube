import type { ApiDto } from '@viewtube/shared';

export const getDislikes = (id: string | string[]) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'DislikeDto'>>(`${apiUrl.value}videos/${id}/dislikes`);
};

/** Used to refresh a SABR session once its streaming URL expires. */
export const getVideoInfo = (id: string) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'VTVideoInfoDto'>>(`${apiUrl.value}videos/${id}`);
};
