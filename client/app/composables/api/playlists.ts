import type { ApiDto, ApiErrorDto } from '@viewtube/shared';

export const useGetPlaylist = (id: string) => {
  const { apiUrl } = useApiUrl();
  const { vtFetch } = useVtFetch();

  return useLazyAsyncData<ApiDto<'VTPlaylistPageDto'>, ApiErrorDto>(`playlist-${id}`, () =>
    vtFetch(`${apiUrl.value}playlists/${id}`)
  );
};
