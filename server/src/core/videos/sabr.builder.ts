import { Logger } from '@nestjs/common';
import { VTSabrDto, VTSabrFormatDto } from 'server/mapper/dto/vt-sabr.dto';
import type { Innertube } from 'youtubei.js';
import { Constants } from 'youtubei.js';

type VideoInfo = Awaited<ReturnType<Innertube['getInfo']>>;

const logger = new Logger('SabrBuilder');

/**
 * The DASH manifest carries `sabr://` URLs, which the client's SABR adapter turns into
 * protobuf POSTs to the streaming URL. null when the video has no SABR endpoint.
 */
export const buildSabrBlock = async (
  videoInfo: VideoInfo,
  client: Innertube,
  contentPoToken?: string | null
): Promise<VTSabrDto | null> => {
  const streamingData = videoInfo.streaming_data;
  const rawStreamingUrl = streamingData?.server_abr_streaming_url;
  const ustreamerConfig =
    videoInfo.player_config?.media_common_config?.media_ustreamer_request_config
      ?.video_playback_ustreamer_config;

  if (!rawStreamingUrl || !ustreamerConfig) return null;

  // The endpoint carries a scrambled `n` like any playback URL; a failed decipher is logged
  // because YouTube then rejects the URL.
  let streamingUrl = rawStreamingUrl;
  try {
    streamingUrl = await client.session.player.decipher(rawStreamingUrl);
  } catch (error) {
    logger.warn(`Could not decipher the SABR streaming URL: ${error?.message ?? error}`);
  }

  // MediaInfo.toDash only forwards `manifest_options`, so `is_sabr` goes there rather than
  // at the top level, where DashOptions also declares it.
  const dashManifest = await videoInfo.toDash({
    url_transformer: (url: URL) => {
      url.searchParams.append('__host', url.host);
      return url;
    },
    manifest_options: { is_sabr: true }
  });

  return {
    streamingUrl,
    dashManifest,
    ustreamerConfig,
    // The token bound to *this* video, not the client's session token: the SABR body is
    // checked against the same binding the player request carried.
    poToken: contentPoToken ?? client.session.po_token,
    formats: (streamingData.adaptive_formats ?? []).map(toSabrFormat),
    clientInfo: {
      clientName: Number(Constants.CLIENT_NAME_IDS[client.session.client_name]),
      clientVersion: client.session.client_version,
      osName: client.session.context.client.osName,
      osVersion: client.session.context.client.osVersion,
      deviceMake: client.session.context.client.deviceMake,
      deviceModel: client.session.context.client.deviceModel
    }
  };
};

const toSabrFormat = (format: any): VTSabrFormatDto => ({
  itag: format.itag,
  lastModified: String(format.last_modified_ms ?? format.last_modified ?? ''),
  bitrate: format.bitrate,
  approxDurationMs: Number(format.approx_duration_ms ?? 0),
  xtags: format.xtags,
  width: format.width,
  height: format.height,
  contentLength: format.content_length ? Number(format.content_length) : undefined,
  audioTrackId: format.audio_track?.id,
  mimeType: format.mime_type,
  isDrc: format.is_drc,
  isVb: format.is_vb,
  quality: format.quality,
  qualityLabel: format.quality_label,
  averageBitrate: format.average_bitrate,
  audioQuality: format.audio_quality,
  language: format.language ?? undefined,
  isDubbed: format.is_dubbed,
  isAutoDubbed: format.is_auto_dubbed,
  isDescriptive: format.is_descriptive,
  isSecondary: format.is_secondary,
  isOriginal: format.is_original
});
