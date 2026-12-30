import { VTThumbnailDto } from 'server/mapper/dto/vt-thumbnail.dto';

type ThumbnailApproximation = Pick<VTThumbnailDto, 'url' | 'width' | 'height'>;

export type PlaylistPageApproximation = {
  info?: {
    title?: string;
    description?: string;
    author?: {
      id?: string;
      name?: string;
      url?: string;
      thumbnails?: Array<ThumbnailApproximation>;
    } | null;
    thumbnails?: Array<ThumbnailApproximation>;
    total_items?: string;
    views?: string;
    last_updated?: string;
  };
  page?: { microformat?: { is_unlisted?: boolean } | null };
  items?: Array<unknown>;
};
