/**
 * User playlists, channel uploads, favorites, albums and YouTube Music lists.
 */
const PLAYLIST_ID_PATTERN = /^(PL|UU|FL|OLAK5uy_|RDCLAK5uy_)[\w-]{16,41}$/;

/** Url-safe base64, with the padding either plain or percent-encoded. */
const CONTINUATION_PATTERN = /^[\w-]{1,2000}(=|%3D){0,2}$/;

export const isPlaylistId = (value: unknown): value is string =>
  typeof value === 'string' && PLAYLIST_ID_PATTERN.test(value);

export const isPlaylistContinuation = (value: unknown): value is string =>
  typeof value === 'string' && CONTINUATION_PATTERN.test(value);
