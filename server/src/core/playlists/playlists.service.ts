import { BadRequestException, Injectable } from '@nestjs/common';
import { innertubeClient } from 'server/common/innertube/innertube';
import { isInvalidArgument } from 'server/common/innertube/innertube-errors';
import { sanitizeHtmlString } from 'server/common/sanitize-html';
import { toVTPlaylistPageDto } from 'server/mapper/converter/playlist/vt-playlist-page.converter';
import { toVTVideoDtoList } from 'server/mapper/converter/video/vt-video-node.converter';
import { VTPlaylistPageDto } from 'server/mapper/dto/vt-playlist-page.dto';
import { VTPlaylistVideosDto } from 'server/mapper/dto/vt-playlist-videos.dto';
import { YT } from 'youtubei.js';
import { extractPlaylistContinuation } from './playlist-continuation';
import { isPlaylistGone, playlistNotFound, playlistUpstreamFailed } from './playlist-errors';
import { isPlaylistContinuation, isPlaylistId } from './playlist-identifier';

@Injectable()
export class PlaylistsService {
  async getPlaylist(playlistId: string): Promise<VTPlaylistPageDto> {
    if (!isPlaylistId(playlistId)) {
      throw new BadRequestException('Invalid playlist ID');
    }

    try {
      const innertube = await innertubeClient();
      const playlist = await innertube.getPlaylist(playlistId);
      const playlistPage = toVTPlaylistPageDto(playlistId, playlist as never);

      return {
        ...playlistPage,
        description: sanitizeHtmlString(playlistPage.description),
        continuation: extractPlaylistContinuation(playlist)
      };
    } catch (error) {
      if (isPlaylistGone(error)) playlistNotFound();

      playlistUpstreamFailed(error);
    }
  }

  async getPlaylistContinuation(continuation: string): Promise<VTPlaylistVideosDto> {
    if (!isPlaylistContinuation(continuation)) {
      throw new BadRequestException('Invalid playlist continuation');
    }

    try {
      const innertube = await innertubeClient();
      const response = await innertube.actions.execute('/browse', { continuation, parse: false });
      const playlist = new YT.Playlist(innertube.actions, response);

      return {
        videos: toVTVideoDtoList(playlist.items),
        continuation: extractPlaylistContinuation(playlist)
      };
    } catch (error) {
      if (isInvalidArgument(error)) {
        throw new BadRequestException('Invalid playlist continuation');
      }

      playlistUpstreamFailed(error);
    }
  }
}
