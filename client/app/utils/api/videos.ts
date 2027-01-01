import type { ApiDto } from '@viewtube/shared';

export const getDislikes = (id: string | string[]) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'DislikeDto'>>(
    `${apiUrl.value}videos/${encodeURIComponent(id.toString())}/dislikes`
  );
};

/** Used to refresh a SABR session once its streaming URL expires. */
export const getVideoInfo = (id: string) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'VTVideoInfoDto'>>(`${apiUrl.value}videos/${encodeURIComponent(id)}`);
};

/** For the server's log only. A beacon, because the page is often left right after. */
export const reportPlaybackEnd = (report: ApiDto<'PlaybackReportRequestDto'>): void => {
  const { apiUrl } = useApiUrl();
  const body = new Blob([JSON.stringify(report)], { type: 'application/json' });
  navigator.sendBeacon(`${apiUrl.value}videoplayback/report`, body);
};
