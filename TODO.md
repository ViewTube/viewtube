# TODO

- [ ] **[high] Nothing limits how many videos the whole server opens.** Every visitor has a limit
  (`server/src/limits/README.md`), but many visitors together can still get the server blocked by YouTube. Searches
  already wait for their turn (`LimitsService.waitForTurn`). Opened videos need the same.
- [ ] **[high] A search sometimes shows no results.** `search.service.ts` only reads the first section of YouTube's
  answer that isn't empty. It probably had nothing ViewTube can show when this happened, with the videos in a later
  one. The empty answer is then cached.
- [ ] **[high] No video id validation before hitting YouTube.** `/api/videos/zz` spends a full innertube round trip
  learning that a two-character id can't exist. Playlists already reject locally (`isPlaylistId`,
  `core/playlists/playlist-identifier.ts`) and `isChannelId` (`core/channels/channel-identifier.ts:14`) exists for
  channels. An 11-character charset check on the video route costs nothing and removes the cheapest id spam.
- [ ] **[high] Failures are never cached, so every bad id is a fresh upstream call.** `CacheInterceptor` stores only on
  the success path (`next.handle().pipe(tap(...))`); `tap`'s next callback doesn't fire for thrown exceptions, so the
  `@CacheTTL`s on every core controller do nothing for a 404. `ApiExceptionFilter` answers errors `no-store`, so a
  shared cache in front of the instance no longer absorbs repeats either.
  - Worth a short negative cache: 30-60s on 404 only (well under the 5 min success TTL so a premiere going live or an
    unlisted video turning public isn't stuck), ~10s max on 502.
  - This is an optimisation for accidental amplification (deleted video still linked from a popular page, a crawler),
    not a defence — the key space is attacker-controlled and filling redis with it is free; the defence is the
    limit per visitor.
  - `CacheInterceptor` can't be reused: needs something that reads on the way in and writes on the way out, so an
    interceptor with `catchError` rather than the exception filter (which only sees the way out).
  - Note the interceptor is `@nestjs/cache-manager`'s, not ours — there is no `CacheInterceptor` in `server/src`, only
    imports of it. Fixing this means subclassing or replacing it, not editing repo code.
- [ ] **[high] Playlist author links point at the playlist, not the channel.**
  `client/app/components/list/PlaylistEntry.vue:113` picks its link by shape:
  `typeof playlist.author === 'string'` gives `/channel/{authorId}`, anything else falls through to
  `/channel/{playlist.id}`. `VTPlaylistDto.author` is now a `VTAuthorDto`, so the second branch always fires and every
  playlist on the channel home tab links to `/channel/PLxxxxxxxx` — a hard 404. Fix is `playlist.author.id`.
  - Playlists _tab_ is unaffected (passes `hide-author`), which is why
    `tests/cypress/e2e/3-pages/channel.cy.ts` doesn't catch it — worth a home-shelf assertion once fixed.
- [ ] **[high] `/channel/<id>/channels` is a dead url.** `'channels'` was dropped from `pageNames`
  (`client/app/composables/channelPages.ts:3`) and its `swiper-slide` removed, but nothing redirects. An existing link
  leaves `currentPage = 'channels'` and `currentPageIndex = -1`, handed to swiper as `:initial-slide="-1"` — channel
  header renders over an empty body. Fall back to `'home'` when the param isn't in `pageNames`.
- [ ] **[high] Community reposts are dropped.** `channels.service.ts:528` collects only `YTNodes.BackstagePost`, and
  `Memo.getType` matches on the exact `static type` string (youtubei.js `parser/helpers.js`). Both `Post` (subclasses
  `BackstagePost`) and `SharedPost` carry different type names, so reposts never reach the community tab — and if
  YouTube switches the tab to `postRenderer` wholesale the tab goes silently empty rather than erroring. Pass all
  three constructors to `collectFeedNodes`.
- [ ] **[high] Captions can't distinguish two tracks that share a language code.** A video with both "English" and
  "English (auto-generated)" gives both `languageCode: 'en'`, and `captionsState.ts:63` marks a track active with
  `track.languageCode === currentTrackCode`. Selecting either lights up both in `CaptionsSelector.vue`, and the
  auto-generated track can never be selected on its own. Wants a unique per-track id rather than the language code —
  which likely means a field on the DTO, so it is not a one-liner. Reproduces on `dQw4w9WgXcQ`.
- [ ] **[high] Captions need proper rendering.** `captionsState.ts` parses YouTube's timedtext XML into bare lines and
  `CaptionsRenderer.vue` prints them at the bottom centre.
  - **Captions may not load at all right now.** On `dQw4w9WgXcQ`, the only video tried (2026-12-30), timedtext answers
    `200` with an empty body, in the default format as well as with `fmt=vtt` and `fmt=srv3`, and the user gets
    "Cannot read properties of null". Cause not looked into.
  - A track with a single cue throws, because x2js returns an object instead of an array for one `<text>` element.
  - Formatting is dropped by `captionHtmlToText`, and cue positions are ignored. Render formatting as elements, never
    through `v-html`: the text comes from whoever uploaded the video.
  - `client/app/utils/webVTTParser.ts` parses cue settings and formatting tags into a tree, but nothing imports it. Use
    it or delete it.
- [x] **[high] ~~Videos stop after about a minute.~~** YouTube stops nearly every video there unless the requests
  carry a token from the minter in its own page. The optional `minter/` container provides one per video, and the
  optional `egress/` container gets around the bot check on the server's address. See
  `server/src/common/playback/README.md`.
  - Not tested yet: a token that turns 24 hours old during playback, and many viewers on tokens from one page over a
    longer time.
  - Later: a queue for opened videos, and the state of both containers on the admin page.
- [ ] **[low] `/api/videoplayback` logs a 500 for a normal client abort.** The SABR adapter cuts the UMP stream as soon
  as it has its segment, which reaches the proxy as `AbortError: Request aborted` and is logged by
  `ApiExceptionFilter` at ERROR level with the full googlevideo URL attached. Routine behaviour filling the log with
  noise that reads as a server fault; wants recognising as a client disconnect rather than an error.
- [ ] **[low] `manifestFormatId` in `sabrPlayerAdapter.ts` is a workaround for a googlevideo gap.** youtubei.js names
  audio representations `itag[-audioTrackId][-drc][-vb]`; googlevideo's `FormatKeyUtils.getUniqueFormatId` stops at
  `-drc`. Delete the helper if googlevideo learns about `vb`, rather than letting the two schemes drift.
- [ ] **[low] Multi-language audio switching is unverified.** `setLanguage()` has never been exercised against a video
  with real dubbed tracks — every video used in testing has exactly one distinct audio track. The `vb` bug was a
  multi-audio-variant problem, so this is the likeliest place another one hides.
- [ ] **[low] `proxyStream` trusts the `originUrl` query parameter** and reflects it into rewritten `.m3u8` bodies
  (`server/src/core/proxy/proxy.service.ts`). Only affects the caller's own response, so not a live vulnerability, but
  the origin should be derived server-side rather than taken from the client.
- [ ] **[high] Members-only videos not handled on the watch page.** `getInfo` on one returns
  `playability_status.status: "UNPLAYABLE"` with YouTube's upsell as the reason ("This video is available to this
  channel's members on level: … Join this channel to get access to members-only content…").
  `extractAvailability` (`server/src/mapper/converter/video-info/vt-video-info.extractors.ts`) passes that string
  through untouched, and `watch.vue:80` shows it as a generic error toast — viewer gets a call to action ViewTube
  can't fulfil, with no indication the video is members-only rather than broken. Already special-cases the
  age-restriction reason a few lines above; members-only wants the same treatment.
  - Channel listing side handled separately: lockups carry
    `metadata.metadata_rows[].badges[]` of `{ text: "Members only", style: "BADGE_MEMBERS_ONLY" }` — same signal the
    watch page could surface on an entry before the click.
  - While in there: `extractAvailability` calls `playabilityReason.includes('confirm your age')` unguarded
    (`vt-video-info.extractors.ts:138`), so a non-OK status with no reason string throws.
- [ ] **[high] `...autocomplete?q=` requests should not be sent.**
- [ ] **[low] Turn `strictNullChecks` back on.** Off in both `server/tsconfig.json` and `client/tsconfig.json`. Set in
  `🏗️ Switch to a yarn 2 monorepo (#988)`, 2021-10-15 — collateral from a build migration, never a typing decision.
  Pays off most in the extractor layer: `video.id || video.videoId || video.videoID` is exactly what the flag is for.
  Long slog; `mapper/` alone would capture most of the value.
- [ ] **[low] Drop `| any` from a converter signature.** One instance left:
  `toVTVideoDto = (video: VideoSourceApproximation | any)` (`mapper/converter/video/vt-video.converter.ts:29`). The
  union collapses to `any` and disables checking at precisely the boundary the ~2400 lines of
  `*-source-approximation.ts` were written to protect. A one-line fix now that the rest have gone.
- [ ] **[low] `metadata.ts` churns nondeterministically.** Every `nest build` reorders string-literal union members
  (`["none","skip"]` <-> `["skip","none"]`), so this tracked generated file produces spurious diffs on every build.
  Either sort it post-generation or stop tracking it and generate in CI.
- [ ] **[low] Largest files, where bugs will be**: `client/app/utils/webVTTParser.ts` (782, hand-rolled),
  `client/app/pages/watch.vue` (768), `client/app/components/list/VideoEntry.vue` (653).
- [ ] **[low] `CHANGELOG.md` has lapsed** — nothing since 0.17.0 (`#2940`) while `package.json` is 0.17.1, and it still
  feeds the release job (`moisout/changelog-create-release`). Either resume it or decide it's retired.
- [x] **[scale] ~~Remove the hardcoded `po_token` / `visitor_data`~~** — done 2026-08-27, along with the `[high]`
  duplicate of the same entry. `VIEWTUBE_PO_TOKEN` / `VIEWTUBE_VISITOR_DATA` remain as a manual override.
  - **The "no `po_token` is needed" conclusion first recorded here was wrong**: it rested on a probe that sends one
    request per case, and YouTube only stops a video after about a minute of media. See the entry above.
- [x] **[scale] ~~Record the deployment topology.~~** `docker-compose.yml` has ViewTube with the minter and the egress,
  and `server/src/common/playback/README.md` says what each setup gives.
- [ ] **[scale] `VIEWTUBE_PROXY_URL` is undocumented.** It is in the Joi schema now, but in no doc. With an egress it
  is not used for YouTube.
- [x] **[scale] ~~`useProxy` is a boolean where an egress policy belongs.~~** With an egress, a video's requests leave
  through the exit it was opened on and everything else through any active exit (`common/playback/egress.client.ts`).
  Without one, `useProxy: true` still means the single `VIEWTUBE_PROXY_URL`.
- [ ] **[scale] Agent pool constant mismatch** in `server/src/common/proxyAgent.ts`: `proxyAgentUses = 100` bounds
  cleanup, but reuse requires `usages < 10`. Once every pooled agent for a URI passes 10 uses, a fresh `ProxyAgent` is
  allocated per request and none are closed until one reaches 100. Invisible at low traffic, continuous churn at
  scale. Given the commit was `✨ Store proxyAgents temporarily (#2901)`, the 10-vs-100 gap looks unintentional.
  - Inert on the current deployment (see above).
- [wontfix] **In-process SSR via `global.nestApp.inject()`.** Skips a loopback round trip; the cost is that the
  client can't be deployed separately from the server. Correct for a single-container product, but a one-way door.
- [wontfix] **`core/proxy` and the tsconfig strictness flags are pre-2023 code.** Read as legacy to be corrected,
  not as patterns to imitate elsewhere.
