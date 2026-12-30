import { VTPlaylistDto } from './vt-playlist.dto';
import { VTVideoDto } from './vt-video.dto';

export class VTPlaylistPageDto extends VTPlaylistDto {
  description?: string;
  viewCount?: number;
  lastUpdated?: {
    date?: Date;
    text?: string;
  };
  isUnlisted?: boolean;
  videos: Array<VTVideoDto>;
  continuation?: string;
}
