import type { PlayerState } from './types';

type ElementStateOptions = {
  onEnded: () => void;
  autoplay?: boolean;
  onAutoplayBlocked?: () => void;
};

/**
 * Mirrors the media element's events into PlayerState and returns a cleanup. `duration`,
 * `live` and `liveEdge` are left to the adapters: `videoEl.duration` is Infinity on live.
 */
export const useElementState = (
  videoEl: HTMLVideoElement,
  state: PlayerState,
  { onEnded, autoplay, onAutoplayBlocked }: ElementStateOptions
): (() => void) => {
  const listeners: Array<[string, EventListener]> = [];

  const on = (event: string, listener: EventListener) => {
    videoEl.addEventListener(event, listener);
    listeners.push([event, listener]);
  };

  on('canplay', () => {
    state.buffering = false;
  });
  on('playing', () => {
    state.playing = true;
    state.buffering = false;
  });
  on('pause', () => {
    state.playing = false;
    state.buffering = false;
  });
  on('waiting', () => {
    state.buffering = true;
  });
  on('ended', () => {
    state.playing = false;
    state.buffering = false;
    onEnded();
  });

  on('timeupdate', () => {
    state.currentTime = videoEl.currentTime;
    state.bufferLevel = getBufferAhead(videoEl);
  });

  on('volumechange', () => {
    state.volume = videoEl.volume;
    state.muted = videoEl.muted;
  });

  on('error', () => {
    state.error = {
      code: 'element',
      message: videoEl.error?.message || 'There was an error playing the video',
      fatal: true
    };
  });

  if (autoplay) {
    // Once only: canplay fires again after every seek and stall.
    const tryAutoplay = () => {
      videoEl.removeEventListener('canplay', tryAutoplay);
      videoEl.play().catch(() => onAutoplayBlocked?.());
    };
    on('canplay', tryAutoplay);
  }

  return () => {
    listeners.forEach(([event, listener]) => videoEl.removeEventListener(event, listener));
    listeners.length = 0;
  };
};

const getBufferAhead = (videoEl: HTMLVideoElement): number => {
  const { buffered, currentTime } = videoEl;

  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= currentTime && buffered.end(i) >= currentTime) {
      return Math.max(0, buffered.end(i) - currentTime);
    }
  }
  return 0;
};

/** The element drops seeks made before its metadata has loaded. */
export const seekOnLoadedMetadata = (videoEl: HTMLVideoElement, time: number) => {
  if (!time) return;

  if (videoEl.readyState >= HTMLMediaElement.HAVE_METADATA) {
    videoEl.currentTime = time;
    return;
  }
  videoEl.addEventListener(
    'loadedmetadata',
    () => {
      videoEl.currentTime = time;
    },
    { once: true }
  );
};
