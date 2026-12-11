/** Mirrors googlevideo's SabrFormat; the client passes these to setServerAbrFormats as is. */
export class VTSabrFormatDto {
  itag: number;
  lastModified: string;
  bitrate: number;
  approxDurationMs: number;
  xtags?: string;
  width?: number;
  height?: number;
  contentLength?: number;
  audioTrackId?: string;
  mimeType?: string;
  isDrc?: boolean;
  isVb?: boolean;
  quality?: string;
  qualityLabel?: string;
  averageBitrate?: number;
  audioQuality?: string;
  language?: string;
  isDubbed?: boolean;
  isAutoDubbed?: boolean;
  isDescriptive?: boolean;
  isSecondary?: boolean;
  isOriginal?: boolean;
}

/** Sent verbatim in the SABR request's `streamerContext.clientInfo`. */
export class VTSabrClientInfoDto {
  /** Numeric innertube client id, e.g. 1 for WEB. */
  clientName: number;
  clientVersion: string;
  osName: string;
  osVersion: string;
  deviceMake?: string;
  deviceModel?: string;
}

export class VTSabrDto {
  /** Deciphered SABR endpoint; the client points its host at the videoplayback proxy. */
  streamingUrl: string;
  /** DASH manifest with `sabr://` BaseURLs. */
  dashManifest: string;
  /** base64 `video_playback_ustreamer_config` from the player response. */
  ustreamerConfig: string;
  poToken?: string;
  formats: Array<VTSabrFormatDto>;
  clientInfo: VTSabrClientInfoDto;
}
