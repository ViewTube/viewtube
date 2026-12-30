import dayjs from 'dayjs';
import { VTPlaylistPageDto } from 'server/mapper/dto/vt-playlist-page.dto';
import { VTPlaylistDto } from 'server/mapper/dto/vt-playlist.dto';
import { VTThumbnailDto } from 'server/mapper/dto/vt-thumbnail.dto';
import { fixUrl } from 'server/mapper/utils/fix-url';
import { getHandleFromUrl } from 'server/mapper/utils/handle';
import { parseRelativeTime } from 'server/mapper/utils/parse-relative-time';
import { parseShortenedNumber } from 'server/mapper/utils/shortened-number';
import { PlaylistPageApproximation } from './playlist-page-source-approximation';

const videoCountRegex = /\b(videos?|episodes?)$/i;
const viewCountRegex = /\bviews?$/i;
const updatedRegex = /\bupdated\b/i;

const MISSING_TEXT = 'N/A';

const mapThumbnails = (
  thumbnails: Array<Pick<VTThumbnailDto, 'url' | 'width' | 'height'>>
): Array<VTThumbnailDto> => {
  return thumbnails?.map(thumbnail => ({
    url: fixUrl(thumbnail.url),
    width: thumbnail.width,
    height: thumbnail.height
  }));
};

const findStat = (playlist: PlaylistPageApproximation, pattern: RegExp): string => {
  const { total_items, views, last_updated } = playlist?.info ?? {};

  return [total_items, views, last_updated].find(stat => pattern.test(stat ?? ''));
};

const parseStat = (stat: string): number => {
  if (!stat) return undefined;

  return /\d/.test(stat) ? parseShortenedNumber(stat) : 0;
};

export const extractPlaylistVideoCount = (playlist: PlaylistPageApproximation): number => {
  return parseStat(findStat(playlist, videoCountRegex));
};

export const extractPlaylistViewCount = (playlist: PlaylistPageApproximation): number => {
  return parseStat(findStat(playlist, viewCountRegex));
};

const parseUpdatedDate = (updatedText: string): Date => {
  const time = updatedText.replace(/^(last )?updated (on )?/i, '');

  if (/^today$/i.test(time)) return dayjs().startOf('day').toDate();
  if (/^yesterday$/i.test(time)) return dayjs().subtract(1, 'day').startOf('day').toDate();

  const date = parseRelativeTime(time) ?? dayjs(time);

  return date.isValid() ? date.toDate() : undefined;
};

export const extractPlaylistLastUpdated = (
  playlist: PlaylistPageApproximation
): VTPlaylistPageDto['lastUpdated'] => {
  const text = findStat(playlist, updatedRegex);
  if (!text) return undefined;

  return { text, date: parseUpdatedDate(text) };
};

export const extractPlaylistThumbnails = (
  playlist: PlaylistPageApproximation
): Array<VTThumbnailDto> => {
  return mapThumbnails(playlist?.info?.thumbnails);
};

export const extractPlaylistAuthor = (
  playlist: PlaylistPageApproximation
): VTPlaylistDto['author'] => {
  const author = playlist?.info?.author;

  if (!author?.name || author.name === MISSING_TEXT) return undefined;

  return {
    id: author.id,
    name: author.name.replace(/^by /, ''),
    thumbnails: mapThumbnails(author.thumbnails),
    handle: getHandleFromUrl(author.url)
  };
};
