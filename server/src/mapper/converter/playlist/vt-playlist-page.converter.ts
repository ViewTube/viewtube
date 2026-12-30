import { toVTVideoDtoList } from 'server/mapper/converter/video/vt-video-node.converter';
import { VTPlaylistPageDto } from 'server/mapper/dto/vt-playlist-page.dto';
import { PlaylistPageApproximation } from './playlist-page-source-approximation';
import {
  extractPlaylistAuthor,
  extractPlaylistLastUpdated,
  extractPlaylistThumbnails,
  extractPlaylistVideoCount,
  extractPlaylistViewCount
} from './vt-playlist-page.extractors';

export const toVTPlaylistPageDto = (
  id: string,
  playlist: PlaylistPageApproximation
): VTPlaylistPageDto => {
  return {
    type: 'playlist',
    id,
    title: playlist?.info?.title,
    description: playlist?.info?.description,
    author: extractPlaylistAuthor(playlist),
    thumbnails: extractPlaylistThumbnails(playlist),
    videoCount: extractPlaylistVideoCount(playlist),
    viewCount: extractPlaylistViewCount(playlist),
    lastUpdated: extractPlaylistLastUpdated(playlist),
    isUnlisted: playlist?.page?.microformat?.is_unlisted,
    videos: toVTVideoDtoList(playlist?.items)
  };
};
