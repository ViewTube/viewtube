import type { ApiDto } from '@viewtube/shared';

export const getPlaylist = (id: string) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'VTPlaylistPageDto'>>(`${apiUrl.value}playlists/${id}`);
};

export const getPlaylistContinuation = (continuation: string) => {
  const { apiUrl } = useApiUrl();

  return vtClientFetch<ApiDto<'VTPlaylistVideosDto'>>(`${apiUrl.value}playlists/continuation`, {
    query: {
      continuation
    }
  });
};
