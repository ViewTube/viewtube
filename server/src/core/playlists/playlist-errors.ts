import { BadGatewayException, Logger, NotFoundException } from '@nestjs/common';
import { isInvalidArgument } from 'server/common/innertube/innertube-errors';

const logger = new Logger('PlaylistErrors');

export const playlistNotFound = (): never => {
  throw new NotFoundException({
    message: 'Playlist not found',
    description: 'No playlist exists for that id, or it is not public'
  });
};

export const playlistUpstreamFailed = (error?: { message?: string }): never => {
  // `ApiExceptionFilter` logs the 502 itself, but cannot see the youtubei.js message
  logger.debug(`Reading playlist failed: ${error?.message ?? 'no reason given'}`);

  throw new BadGatewayException({
    message: 'Error reading playlist',
    description: 'YouTube did not answer with anything usable'
  });
};

/** A missing, private or unviewable playlist is answered with an error alert instead of a page. */
export const isPlaylistGone = (error: { info?: unknown }): boolean =>
  (error?.info as { alert_type?: string })?.alert_type === 'ERROR' || isInvalidArgument(error);
