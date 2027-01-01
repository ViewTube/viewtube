import { SabrStreamingAdapter } from 'googlevideo/sabr-streaming-adapter';
import type { SabrFormat } from 'googlevideo/shared-types';
import shaka from 'shaka-player/dist/shaka-player.compiled';
import { useElementState } from '../elementState';
import { normalizeHeight } from '../format';
import {
  mapLanguageList,
  mapVideoTracks,
  type EngineAudioTrack,
  type EngineVideoRepresentation
} from '../mappers';
import type { AdapterContext, PlayerAdapter, PlayerSource, SabrFormatLike } from '../types';
import { SABR_ATTESTATION_REQUIRED, SABR_NO_MEDIA } from './sabrPlayerAdapter';

type SabrPlayerSource = Extract<PlayerSource, { kind: 'sabr' }>;

const MAX_FAILED_RELOADS = 2;

type ShakaErrorDetail = {
  code?: number;
  severity?: number;
  data?: unknown[];
};

/** Shaka's compiled build reports bare error codes; translate them for the viewer. */
const describeShakaError = (detail: ShakaErrorDetail | undefined, hadToken: boolean): string => {
  const httpStatus = findHttpStatus(detail);

  if (carriesMarker(detail, SABR_ATTESTATION_REQUIRED)) {
    return hadToken
      ? 'YouTube stopped sending this video because it no longer accepts this server’s proof that a real browser is playing it. The server’s admin has to look into it.'
      : 'YouTube stopped sending this video after about a minute because this server cannot prove that a real browser is playing it. Its admin can set that up.';
  }
  if (isNoMedia(detail)) {
    return 'YouTube stopped sending this video’s stream. Reloading the page usually helps.';
  }
  if (httpStatus === 403) {
    return 'YouTube refused this playback request. Streaming through the SABR protocol is not working yet.';
  }
  if (httpStatus) {
    return `YouTube returned HTTP ${httpStatus} while loading the video.`;
  }
  if (detail?.code === 1001 || detail?.code === 1002) {
    return 'The video stream could not be loaded.';
  }
  return `The video could not be played (player error ${detail?.code ?? 'unknown'}).`;
};

const isNoMedia = (detail?: ShakaErrorDetail): boolean => carriesMarker(detail, SABR_NO_MEDIA);

/** Searches nested errors: a fatal error carries the last recoverable one in its data. */
const carriesMarker = (
  detail: ShakaErrorDetail | undefined,
  marker: string,
  depth = 0
): boolean => {
  if (!detail || depth > 3) return false;

  for (const entry of detail.data ?? []) {
    if (entry === marker) return true;
    if (
      entry &&
      typeof entry === 'object' &&
      carriesMarker(entry as ShakaErrorDetail, marker, depth + 1)
    ) {
      return true;
    }
  }
  return false;
};

const findHttpStatus = (detail?: ShakaErrorDetail, depth = 0): number | undefined => {
  if (!detail || depth > 3) return undefined;

  for (const entry of detail.data ?? []) {
    if (typeof entry === 'number' && entry >= 100 && entry < 600) return entry;
    if (entry && typeof entry === 'object') {
      const nested = findHttpStatus(entry as ShakaErrorDetail, depth + 1);
      if (nested) return nested;
    }
  }
  return undefined;
};

/** Plays VOD over SABR with Shaka and googlevideo; see ../README.md. */
export const createSabrAdapter = async (
  ctx: AdapterContext,
  initialSource: PlayerSource
): Promise<PlayerAdapter> => {
  if (initialSource.kind !== 'sabr') {
    throw new Error(`sabrAdapter received a '${initialSource.kind}' source`);
  }
  const { ShakaSabrPlayerAdapter } = await import('./sabrPlayerAdapter');

  shaka.polyfill.installAll();

  const player = new shaka.Player();
  await player.attach(ctx.videoElementRef.value);

  let destroyed = false;

  /**
   * The max-quality cap as Shaka restrictions: the largest frame among formats within the
   * capped tiers. A plain maxHeight cap would over-restrict portrait video.
   */
  const qualityRestrictions = (formats: SabrFormatLike[]) => {
    const unrestricted = { maxWidth: Infinity, maxHeight: Infinity };
    const cap = parseInt(ctx.maximumQuality?.replace('p', '') ?? '', 10);
    if (!Number.isFinite(cap)) return unrestricted;

    const videoFormats = formats.filter(format => format.width && format.height);
    if (videoFormats.length === 0) return unrestricted;

    const tierOf = (format: SabrFormatLike) => normalizeHeight(format.width, format.height);
    const smallestTier = Math.min(...videoFormats.map(tierOf));

    // A cap below every tier falls back to the smallest one.
    const allowed = videoFormats.filter(format => tierOf(format) <= Math.max(cap, smallestTier));

    return {
      maxWidth: Math.max(...allowed.map(format => format.width)),
      maxHeight: Math.max(...allowed.map(format => format.height))
    };
  };

  player.configure({
    abr: { enabled: true },
    streaming: {
      // The server only serves a bounded amount ahead (NEXT_REQUEST_POLICY asks for 15s),
      // so a larger goal just produces declined requests.
      bufferingGoal: 30,
      rebufferingGoal: 2
    },
    manifest: {
      // Thumbnail tracks are large, and the seekbar preview comes from the DTO.
      disableThumbnails: true
    }
  });

  // videoSource already pointed it at the proxy; the bare endpoint re-routes redirects.
  const proxyEndpoint = (() => {
    const url = new URL(initialSource.sabr.streamingUrl, window.location.origin);
    return `${url.origin}${url.pathname}`;
  })();

  // Read through this rather than captured: a reload swaps the session, and googlevideo asks for
  // the token and the route on every request.
  let current = initialSource.sabr;

  const sabr = new SabrStreamingAdapter({
    playerAdapter: new ShakaSabrPlayerAdapter(proxyEndpoint, () => current),
    clientInfo: initialSource.sabr.clientInfo
  });

  // Registered only once there is a token: googlevideo sends whatever the callback returns, and
  // an empty token is worse than none.
  let sendsToken = false;
  const sendToken = () => {
    if (sendsToken || !current.poToken) return;
    sendsToken = true;
    sabr.onMintPoToken(async () => current.poToken ?? '');
  };

  /**
   * YouTube gives a session contexts to send back, and googlevideo keeps them across a reload.
   * A new session that gets the old ones is answered with errors only.
   */
  const dropSessionContexts = () => {
    const kept = sabr as unknown as {
      sabrContexts?: Map<number, unknown>;
      activeSabrContextTypes?: Set<number>;
    };
    kept.sabrContexts?.clear();
    kept.activeSabrContextTypes?.clear();
  };

  const applySource = (source: SabrPlayerSource) => {
    if (source.sabr.trace !== current.trace) dropSessionContexts();
    current = source.sabr;
    sendToken();
    sabr.setStreamingURL(source.sabr.streamingUrl);
    sabr.setUstreamerConfig(source.sabr.ustreamerConfig);
    sabr.setServerAbrFormats(source.sabr.formats as SabrFormat[]);
  };

  let failedReloads = 0;

  /** Without this the player would ask for a new session for ever and only show buffering. */
  const giveUpReloading = () => {
    const message =
      'This server could not open the video again after its connection to YouTube broke. Try again in a moment.';
    ctx.state.error = { code: 'sabr-reload', message, fatal: true };
    ctx.state.buffering = false;
    ctx.createMessage({ type: 'error', title: 'Video playback error', message });
    reportPlaybackEnd({
      trace: current.trace,
      videoId: current.videoId,
      kind: 'error',
      position: ctx.videoElementRef.value?.currentTime ?? 0,
      hadToken: !!current.poToken
    });
    void player.unload();
  };

  const reloadSession = async () => {
    if (!ctx.refreshSource) return;

    try {
      const refreshed = await ctx.refreshSource();
      if (refreshed?.kind === 'sabr') {
        applySource(refreshed);
        failedReloads = 0;
        return;
      }
    } catch {
      // Counted below.
    }

    // The request is repeated with the current session, and answered with another reload if the
    // server has given that session up.
    if (++failedReloads >= MAX_FAILED_RELOADS) giveUpReloading();
  };

  // The streaming URL and ustreamer config expire after ~6h and YouTube asks for a reload.
  // googlevideo retries the segment after this callback, so the session is swapped in place.
  sabr.onReloadPlayerResponse(reloadSession);

  // Dev builds only: call window.__vtSabrReload() to exercise a session reload.
  if (import.meta.dev) {
    (window as Window & { __vtSabrReload?: () => Promise<void> }).__vtSabrReload = reloadSession;
  }

  sabr.attach(player);

  const cleanupElementState = useElementState(ctx.videoElementRef.value, ctx.state, {
    onEnded: ctx.onEnded,
    autoplay: ctx.autoplay,
    onAutoplayBlocked: () =>
      ctx.createMessage({
        type: 'error',
        title: 'Autoplay blocked',
        message: 'Allow autoplay for this website to start the video automatically'
      })
  });

  /**
   * The manifest's full variant list, read once per load: getVariantTracks() later omits
   * variants Shaka has temporarily disabled.
   */
  let ladder: shaka.extern.Track[] = [];

  const tierKey = (variant: shaka.extern.Track) =>
    `${normalizeHeight(variant.width ?? 0, variant.height ?? 0)}/${Math.round(
      variant.frameRate ?? 0
    )}/${variant.hdr ?? ''}`;

  /**
   * One entry per resolution tier, not per codec: the SABR server picks the codec. The
   * highest-bitrate variant stands for its tier.
   */
  const videoTiers = (): EngineVideoRepresentation[] => {
    const byTier = new Map<string, shaka.extern.Track>();

    for (const variant of ladder) {
      if (!variant.originalVideoId) continue;
      const key = tierKey(variant);
      const best = byTier.get(key);
      if (
        !best ||
        (variant.videoBandwidth ?? variant.bandwidth) > (best.videoBandwidth ?? best.bandwidth)
      ) {
        byTier.set(key, variant);
      }
    }

    return [...byTier.values()]
      .map(variant => {
        const height = normalizeHeight(variant.width ?? 0, variant.height ?? 0);
        const frameRate = Math.round(variant.frameRate ?? 0);
        return {
          id: variant.originalVideoId,
          label: `${height}p${frameRate > 30 ? frameRate : ''}`,
          bitrate: variant.videoBandwidth ?? variant.bandwidth,
          codec: (variant.videoCodec ?? '').split('.')[0],
          width: variant.width ?? 0,
          height,
          frameRate,
          hdr: variant.hdr === 'PQ' || variant.hdr === 'HLG',
          hdrType: variant.hdr ?? undefined
        };
      })
      .sort((a, b) => a.height - b.height || a.bitrate - b.bitrate);
  };

  const toEngineAudioTracks = (): EngineAudioTrack[] => {
    const byLanguage = new Map<string, EngineAudioTrack>();

    for (const variant of ladder) {
      if (!variant.originalAudioId) continue;
      const language = variant.language || 'und';
      if (byLanguage.has(language)) continue;
      byLanguage.set(language, {
        id: language,
        active: false,
        language,
        label: variant.label || language
      });
    }

    const activeLanguage = player.getVariantTracks().find(variant => variant.active)?.language;
    const active = byLanguage.get(activeLanguage || '');
    if (active) active.active = true;

    return [...byLanguage.values()];
  };

  /**
   * Variants pair audio with video, so prefer the one that keeps the current audio, and
   * match by tier so a temporarily disabled variant still resolves to the picked resolution.
   */
  const findVideoVariant = (representationId: string) => {
    const playable = player.getVariantTracks();
    const active = playable.find(track => track.active);
    const wanted = ladder.find(variant => variant.originalVideoId === representationId);

    const candidates = playable.filter(
      track =>
        track.originalVideoId === representationId || (wanted && tierKey(track) === tierKey(wanted))
    );

    return (
      candidates.find(
        track =>
          track.originalVideoId === representationId &&
          track.originalAudioId === active?.originalAudioId
      ) ??
      candidates.find(track => track.originalVideoId === representationId) ??
      candidates.find(track => track.originalAudioId === active?.originalAudioId) ??
      candidates[0]
    );
  };

  const refreshTracks = () => {
    const active = player.getVariantTracks().find(variant => variant.active);
    const tiers = videoTiers();

    // The menu lists tiers, so the highlight goes to the playing variant's tier.
    const activeTier = active
      ? tiers.find(
          tier =>
            tier.height === normalizeHeight(active.width ?? 0, active.height ?? 0) &&
            tier.frameRate === Math.round(active.frameRate ?? 0)
        )
      : undefined;

    ctx.state.videoTracks = mapVideoTracks(
      [{ id: 'video', active: true, representations: tiers }],
      activeTier?.id ?? null
    );

    const audioTracks = toEngineAudioTracks();
    ctx.state.languageList = mapLanguageList(audioTracks);
    if (active?.language) ctx.state.selectedLanguage = active.language;
  };

  player.addEventListener('trackschanged', refreshTracks);
  player.addEventListener('variantchanged', refreshTracks);
  player.addEventListener('adaptation', refreshTracks);

  player.addEventListener('error', event => {
    const detail = (event as unknown as { detail?: ShakaErrorDetail }).detail;

    // Shaka retries recoverable errors itself.
    const fatal = detail?.severity !== 1;

    if (!fatal) {
      if (import.meta.dev && !isNoMedia(detail)) {
        console.debug('[sabr] recovered from', detail?.code, detail?.data);
      }
      return;
    }

    // Toast only the first fatal error; Shaka keeps failing on other variants afterwards.
    const alreadyReported = !!ctx.state.error?.fatal;

    const message = describeShakaError(detail, !!current.poToken);
    ctx.state.error = { code: `shaka-${detail?.code ?? 'unknown'}`, message, fatal };
    ctx.state.buffering = false;
    if (!alreadyReported) {
      ctx.createMessage({ type: 'error', title: 'Video playback error', message });
      reportPlaybackEnd({
        trace: current.trace,
        videoId: current.videoId,
        kind: carriesMarker(detail, SABR_ATTESTATION_REQUIRED) ? 'wall' : 'error',
        position: ctx.videoElementRef.value?.currentTime ?? 0,
        hadToken: !!current.poToken
      });
    }
  });

  player.addEventListener('buffering', event => {
    ctx.state.buffering = !!(event as unknown as { buffering?: boolean }).buffering;
  });

  ctx.videoElementRef.value.volume = ctx.defaultVolume.value;
  ctx.state.volume = ctx.defaultVolume.value;
  ctx.state.live = false;
  ctx.state.liveEdge = null;

  const videoEl = () => ctx.videoElementRef.value;

  return {
    async load(source: PlayerSource, startTime: number) {
      if (source.kind !== 'sabr') {
        throw new Error(`sabrAdapter received a '${source.kind}' source`);
      }

      applySource(source);
      player.configure({ restrictions: qualityRestrictions(source.sabr.formats) });

      try {
        await player.load(source.manifest, startTime || undefined);
      } catch (error) {
        const detail = error as ShakaErrorDetail;

        // Interrupted by destroy() or a newer load(), e.g. when leaving the page mid-load.
        if (destroyed || detail?.code === shaka.util.Error.Code.LOAD_INTERRUPTED) throw error;

        // load() rejects instead of firing an 'error' event.
        const message = describeShakaError(detail, !!current.poToken);
        ctx.state.error = { code: `shaka-${detail?.code ?? 'load'}`, message, fatal: true };
        ctx.state.buffering = false;
        ctx.createMessage({ type: 'error', title: 'Video playback error', message });
        throw error;
      }
      if (destroyed) return;

      ladder = player.getVariantTracks();

      if (Number.isFinite(videoEl()?.duration)) ctx.state.duration = videoEl().duration;
      videoEl().loop = ctx.loop;
      ctx.state.loop = ctx.loop;
      refreshTracks();
    },
    play: () => void videoEl()?.play(),
    pause: () => videoEl()?.pause(),
    stop: () => videoEl()?.pause(),
    seekTo: (time: number) => {
      if (videoEl()) videoEl().currentTime = time;
    },
    setVolume: (volume: number) => {
      if (!videoEl()) return;
      videoEl().volume = volume;
      ctx.state.volume = volume;
    },
    setMuted: (muted: boolean) => {
      if (!videoEl()) return;
      videoEl().muted = muted;
      ctx.state.muted = muted;
    },
    setPlaybackRate: (rate: number) => {
      if (!videoEl()) return;
      videoEl().playbackRate = rate;
      ctx.state.speed = rate;
    },
    setLanguage: (language: string) => {
      const audioTrack = player.getAudioTracks().find(track => track.language === language);
      if (!audioTrack) return;

      player.selectAudioTrack(audioTrack);
      ctx.state.selectedLanguage = language;
      refreshTracks();
    },
    setVideoQuality: (_trackId: string, representationId: string | null) => {
      if (representationId === null) {
        player.configure({ abr: { enabled: true } });
        ctx.state.automaticVideoQuality = true;
      } else {
        const variant = findVideoVariant(representationId);
        if (variant) {
          player.configure({ abr: { enabled: false } });
          player.selectVariantTrack(variant, true);
          ctx.state.automaticVideoQuality = false;
        }
      }
      refreshTracks();
    },
    destroy: () => {
      destroyed = true;
      cleanupElementState();
      sabr.dispose();
      player.destroy();
    }
  };
};
