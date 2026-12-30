import { VTVideoDto } from './vt-video.dto';

export class VTPlaylistVideosDto {
  videos: Array<VTVideoDto>;
  continuation?: string;
}
