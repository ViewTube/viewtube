import type { Language, VideoTrack } from '~/interfaces/VideoState';
import type { MessageType } from '~/types/MessageType';

/** Mirrors `VTSabrDto`; fed straight into googlevideo's streaming adapter. */
export interface SabrSource {
  /** SABR endpoint, host already rewritten to the videoplayback proxy. */
  streamingUrl: string;
  formats: Array<SabrFormatLike>;
  ustreamerConfig: string;
  /** Bound to this video. Without one YouTube stops the stream after about a minute. */
  poToken?: string;
  /** The exit the server opened the video on; sent back with every stream request. */
  egress?: string;
  /** Names this playback in the server's logs. */
  trace: string;
  videoId: string;
  clientInfo: {
    clientName: number;
    clientVersion: string;
    osName: string;
    osVersion: string;
    deviceMake?: string;
    deviceModel?: string;
  };
}

/** The subset of googlevideo's SabrFormat the server fills in. */
export interface SabrFormatLike {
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

export type PlayerSource =
  | { kind: 'sabr'; manifest: string; sabr: SabrSource }
  | { kind: 'dash'; manifest: string }
  | { kind: 'hls'; url: string }
  | { kind: 'native'; url: string }
  | { kind: 'none'; reason: string };

export type PlayerSourceKind = PlayerSource['kind'];

/** `reason` value used for the source computed evaluated during SSR; never shown. */
export const SSR_SOURCE_REASON = '__SSR__';

export interface PlayerError {
  code: string;
  message: string;
  fatal: boolean;
}

export interface PlayerState {
  playing: boolean;
  buffering: boolean;
  /** Seconds buffered ahead of the playhead. */
  bufferLevel: number;
  currentTime: number;
  /** Always finite; on live, the live sync position. */
  duration: number;
  /** Derived in videoState.ts from live, liveEdge and duration; adapters don't write it. */
  seekMax: number;
  volume: number;
  muted: boolean;
  loop: boolean;
  speed: number;
  /** Set by the adapter, as are liveEdge and duration. */
  live: boolean;
  /** Seekable edge while live, otherwise null. */
  liveEdge: number | null;
  videoTracks: VideoTrack[];
  languageList: Language[];
  selectedLanguage: string;
  automaticVideoQuality: boolean;
  error: PlayerError | null;
}

export interface PlayerAdapter {
  load(source: PlayerSource, startTime: number): Promise<void>;
  play(): void;
  pause(): void;
  stop(): void;
  seekTo(time: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  setLanguage(language: string): void;
  setVideoQuality(trackId: string, representationId: string | null): void;
  destroy(): void;
}

export interface AdapterContext {
  videoElementRef: Ref<HTMLVideoElement>;
  state: PlayerState;
  defaultVolume: Ref<number>;
  loop: boolean;
  autoplay: boolean;
  maximumQuality: string | undefined;
  onEnded: () => void;
  createMessage: (message: Omit<MessageType, 'dismissed' | 'id'>) => void;
  /**
   * A fresh source for the current video, used by SABR to answer YouTube's reload request.
   * null keeps the current session.
   */
  refreshSource?: () => Promise<PlayerSource | null>;
}
