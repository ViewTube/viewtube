# Video player

`components/flip/Player.vue` renders the player. `composables/videoplayer/videoState.ts` owns its
state and drives one adapter from `adapters/`, chosen in `videoSource.ts` from what the video DTO
carries:

| Source         | Adapter                                 | Used for                                                |
| -------------- | --------------------------------------- | ------------------------------------------------------- |
| `sabr`         | `sabrAdapter` (Shaka + googlevideo)     | VOD                                                     |
| `dash`         | `dashAdapter` (rx-player)               | Videos with a plain manifest and no SABR                |
| `hls`/`native` | `hlsAdapter` (hls.js) / `nativeAdapter` | Live; unreachable while YouTube serves no live manifest |

Adapters write into one `PlayerState` (`types.ts`). `elementState.ts` mirrors the media element's
events into it. `duration`, `live` and `liveEdge` are left to each adapter, because the element
reports `Infinity` for live; `seekMax` is derived from them in `videoState.ts`.

## SABR

YouTube serves VOD segments only through SABR: one protobuf POST per segment to a streaming URL,
answered with a UMP stream.

1. The server (`server/src/core/videos/sabr.builder.ts`) adds a `sabr` block to the video DTO: a
   DASH manifest with `sabr://` BaseURLs, the deciphered streaming URL, the ustreamer config, the
   formats and the innertube client info.
2. `videoSource.ts` points the streaming URL at `/api/videoplayback` (or
   `NUXT_PUBLIC_VIDEOPLAYBACK_PROXY`), keeping the original host in `__host`.
3. Shaka loads the manifest. googlevideo's `SabrStreamingAdapter` turns each segment request into
   a protobuf POST, and `ShakaSabrPlayerAdapter` registers as Shaka's http/https/sabr scheme handler
   so it can decode the UMP response into media before Shaka sees it.
4. The server proxies the POST to googlevideo and streams the response back.

Things that break playback when changed:

- **Redirects.** SABR can redirect to another edge host, which googlevideo then calls directly and
  the browser blocks on CORS. `ShakaSabrPlayerAdapter` routes every request back through the
  proxy, at fetch time: the request URI is the key for googlevideo's request metadata.
- **Content type.** `fetch()` sends an ArrayBuffer body without one. The adapter sets
  `application/x-protobuf`, the only raw body type the server parses.
- **Session reload.** The streaming URL and ustreamer config expire after about six hours, and
  YouTube asks the player to reload. `sabrAdapter` fetches a fresh session (`refreshSource`) and
  swaps it in place. In dev builds, `window.__vtSabrReload()` triggers this.
- **Empty responses.** A response without media is normally the server declining to serve further
  ahead for now (`SABR_NO_MEDIA`); Shaka retries it and the UI ignores it.
- **The `sabr` scheme.** Shaka looks up a request's scheme before request filters rewrite it, so the
  adapter has to be registered for `sabr://` too.
- **Retries.** Shaka runs request filters again on every retry. The adapter hands googlevideo the
  original `sabr://` URL each time; given the rewritten one, it would replace the SABR body.
- **Voice-boost audio.** `manifestFormatId` adds the `-vb` suffix that googlevideo's format ids
  leave out; without it those audio formats never resolve and YouTube returns no media.

## Quality

The menu lists one entry per resolution tier rather than per codec, since the SABR server picks
the codec and the audio bitrate. `normalizeHeight` (`format.ts`) names a frame's tier by the
smallest 16:9 box it fits in, so cinematic crops, 4:3 video and portrait video get the labels
YouTube uses. The max-quality setting is applied by tier on both the SABR and the dash path.

## Attestation gate

Some videos report `STREAM_PROTECTION_STATUS` 2 from the first response, get about a minute of
media and then only policy responses. That is YouTube's attestation gate: googlevideo's own
downloader stops at the same second, and no PO token tried so far, bound to the session or to the
video, gets past it. The player reports it as `SABR_ATTESTATION_REQUIRED` instead of retrying. It
is not a bug in the adapter; the open issue is tracked in `TODO.md`.
