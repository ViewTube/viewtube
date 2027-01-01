import type { ApiDto } from '@viewtube/shared';
import { getVideoInfo } from '~/utils/api/videos';
import { rewriteSabrHost, toManifestDataUri } from '~/utils/videoplayer/proxy';
import { isHlsSupportedNatively } from '~/utils/videoplayer/support';
import { SSR_SOURCE_REASON, type PlayerSource } from '~/utils/videoplayer/types';
import { useIsIOS } from './isIOS';

type SabrBlock = NonNullable<ApiDto<'VTVideoInfoDto'>['sabr']>;

const buildSabrSource = (
  videoId: string,
  sabr: SabrBlock,
  videoPlaybackProxy: string
): PlayerSource => ({
  kind: 'sabr',
  manifest: toManifestDataUri(sabr.dashManifest),
  sabr: {
    streamingUrl: rewriteSabrHost(sabr.streamingUrl, videoPlaybackProxy, sabr),
    formats: sabr.formats,
    ustreamerConfig: sabr.ustreamerConfig,
    poToken: sabr.poToken ?? undefined,
    egress: sabr.egress ?? undefined,
    trace: sabr.trace,
    videoId,
    clientInfo: sabr.clientInfo
  }
});

export const useVideoSource = (video: Ref<ApiDto<'VTVideoInfoDto'>>) => {
  const { isIOSOnIPhone } = useIsIOS();
  // Hoisted: calling this inside the computed would build a new computed each evaluation.
  const { videoPlaybackProxy } = useProxyUrls();

  const source = computed<PlayerSource>(() => {
    // Everything below needs browser globals, and embed/[id].vue renders the player without
    // waiting for the fetch to settle.
    if (!import.meta.client) return { kind: 'none', reason: SSR_SOURCE_REASON };

    const currentVideo = video.value;
    if (!currentVideo) return { kind: 'none', reason: SSR_SOURCE_REASON };

    if (currentVideo.live && currentVideo.hlsManifestUrl) {
      return isHlsSupportedNatively() && isIOSOnIPhone.value
        ? { kind: 'native', url: currentVideo.hlsManifestUrl }
        : { kind: 'hls', url: currentVideo.hlsManifestUrl };
    }

    if (currentVideo.sabr) {
      return buildSabrSource(currentVideo.id, currentVideo.sabr, videoPlaybackProxy);
    }

    return {
      kind: 'none',
      reason: currentVideo.live
        ? "Live stream isn't currently playable"
        : 'No playable source for this video'
    };
  });

  /** A fresh SABR session for the current video, or null to keep the current one. */
  const refreshSource = async (): Promise<PlayerSource | null> => {
    const id = video.value?.id;
    if (!id) return null;

    const refreshed = await getVideoInfo(id);
    if (!refreshed?.sabr) return null;

    return buildSabrSource(id, refreshed.sabr, videoPlaybackProxy);
  };

  return { source, refreshSource };
};
