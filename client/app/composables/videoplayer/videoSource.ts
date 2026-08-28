import type { ApiDto } from '@viewtube/shared';
import { getVideoInfo } from '~/utils/api/videos';
import { proxyManifest, rewriteSabrHost, toManifestDataUri } from '~/utils/videoplayer/proxy';
import { isHlsSupportedNatively } from '~/utils/videoplayer/support';
import { SSR_SOURCE_REASON, type PlayerSource } from '~/utils/videoplayer/types';
import { useIsIOS } from './isIOS';

type SabrBlock = NonNullable<ApiDto<'VTVideoInfoDto'>['sabr']>;

const buildSabrSource = (sabr: SabrBlock, videoPlaybackProxy: string): PlayerSource => ({
  kind: 'sabr',
  manifest: toManifestDataUri(sabr.dashManifest),
  sabr: {
    streamingUrl: rewriteSabrHost(sabr.streamingUrl, videoPlaybackProxy),
    formats: sabr.formats,
    ustreamerConfig: sabr.ustreamerConfig,
    poToken: sabr.poToken ?? undefined,
    clientInfo: sabr.clientInfo
  }
});

export const useVideoSource = (video: Ref<ApiDto<'VTVideoInfoDto'>>) => {
  const config = useRuntimeConfig();
  const { isIOSOnIPhone } = useIsIOS();
  // Hoisted: calling this inside the computed would build a new computed each evaluation.
  const { videoPlaybackProxy } = useProxyUrls();

  const configuredProxy = computed(() => {
    const configured = config.public.videoplaybackProxy;
    return typeof configured === 'string' && configured.length > 0 ? configured : null;
  });

  // Manifest segment URLs keep their /videoplayback path, so this is a proxy origin.
  const proxyOrigin = computed(() => configuredProxy.value ?? `${window.location.origin}/api`);

  // SABR posts to the full videoplayback path; a configured proxy takes this traffic too.
  const sabrEndpoint = computed(() =>
    configuredProxy.value
      ? `${configuredProxy.value.replace(/\/+$/, '')}/videoplayback`
      : videoPlaybackProxy
  );

  const source = computed<PlayerSource>(() => {
    // isHlsSupportedNatively and proxyOrigin both touch browser globals, and embed/[id].vue
    // renders the player without waiting for the fetch to settle.
    if (!import.meta.client) return { kind: 'none', reason: SSR_SOURCE_REASON };

    const currentVideo = video.value;
    if (!currentVideo) return { kind: 'none', reason: SSR_SOURCE_REASON };

    if (currentVideo.live && currentVideo.hlsManifestUrl) {
      return isHlsSupportedNatively() && isIOSOnIPhone.value
        ? { kind: 'native', url: currentVideo.hlsManifestUrl }
        : { kind: 'hls', url: currentVideo.hlsManifestUrl };
    }

    if (currentVideo.sabr) {
      return buildSabrSource(currentVideo.sabr, sabrEndpoint.value);
    }

    if (currentVideo.dashManifest) {
      return {
        kind: 'dash',
        manifest: proxyManifest(currentVideo.dashManifest, proxyOrigin.value)
      };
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

    return buildSabrSource(refreshed.sabr, sabrEndpoint.value);
  };

  return { source, refreshSource };
};
