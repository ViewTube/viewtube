import type { YT } from 'youtubei.js';
import { YTNodes } from 'youtubei.js';

type ContinuationPayload = {
  token?: string;
  commands?: Array<{ continuationCommand?: { token?: string } }>;
};

/**
 * A playlist page can carry a second continuation next to the video list, which loads an empty
 * recommendations section. The one for the next videos sits inside the list instead. In the older
 * of the two layouts YouTube serves, its token is wrapped in a list of commands.
 */
export const extractPlaylistContinuation = (playlist: YT.Playlist): string => {
  const sections: Array<unknown> = playlist.memo.getType(YTNodes.SectionList)[0]?.contents ?? [];

  const nextPage = playlist.memo
    .getType(YTNodes.ContinuationItem, YTNodes.ContinuationItemView)
    .find(node => !sections.includes(node));

  const payload = nextPage?.endpoint?.payload as ContinuationPayload;

  return (
    payload?.token ??
    payload?.commands?.find(command => command.continuationCommand)?.continuationCommand.token
  );
};
