import { CacheInterceptor, CacheTTL } from '@nestjs/cache-manager';
import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Limit } from 'server/limits/limit.decorator';
import { VTPlaylistPageDto } from 'server/mapper/dto/vt-playlist-page.dto';
import { VTPlaylistVideosDto } from 'server/mapper/dto/vt-playlist-videos.dto';
import { PlaylistsService } from './playlists.service';

@ApiTags('Core')
@UseInterceptors(CacheInterceptor)
@Limit('lists')
@Controller('playlists')
export class PlaylistsController {
  constructor(private playlistsService: PlaylistsService) {}

  @Get(':playlistId')
  @CacheTTL(600000)
  getPlaylist(@Param('playlistId') playlistId: string): Promise<VTPlaylistPageDto> {
    return this.playlistsService.getPlaylist(playlistId);
  }

  @Get('continuation')
  @CacheTTL(600000)
  getPlaylistContinuation(
    @Query('continuation') continuation: string
  ): Promise<VTPlaylistVideosDto> {
    return this.playlistsService.getPlaylistContinuation(continuation);
  }
}
