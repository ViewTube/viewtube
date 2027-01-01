# Playback through the minter and the egress

Two optional containers keep videos playing: the [minter](../../../../minter/README.md) makes the
token without which YouTube stops a video after about a minute, and the
[egress](../../../../egress/README.md) gives the server a pool of addresses to reach YouTube from.
`VIEWTUBE_MINTER_URL` and `VIEWTUBE_EGRESS_URL` point to them. Without either, ViewTube works as
before.

| Setup                      | What it gives                                                           |
| -------------------------- | ----------------------------------------------------------------------- |
| ViewTube alone             | Nearly every video stops after about a minute.                          |
| ViewTube + minter          | Videos play to the end, unless YouTube bot-checks the server's address. |
| ViewTube + minter + egress | Videos play to the end through a pool of exits. Bad exits are replaced. |
| ViewTube + egress          | Gets around the bot check, but videos still stop after a minute.        |

The server is written against the containers' `openapi.yaml`. After changing one, run
`pnpm --filter=./server run gen:contracts`, which writes `minter.schema.ts` and `egress.schema.ts`.
A container that is down, or does not speak `v1`, counts as absent and is tried again every 30
seconds.

## Opening a video

`VideosService.getById` does this for a video that is not cached:

1. Makes a **trace**: 12 random characters that name this response in all three logs.
2. Asks the minter for a token bound to the video id (`minter.client.ts`). No token is better than
   one minted for something else, so there is no fallback.
3. Picks an active exit at random, weighted by its free capacity (`egress.client.ts`), and opens the
   video through the Innertube client of that exit. There is one client per exit, because a client
   is one visitor to YouTube.
4. If YouTube refuses the exit (`LOGIN_REQUIRED` for a bot check, or an error for the player
   request), reports it to the egress and tries once more on another exit with the same token. A
   video that is blocked in the exit's country is tried once in another country.
5. Puts the token, the exit and the trace into the response's `sabr` block.

The response is cached in Redis for 5 minutes, or for 30 seconds if the minter is configured but
gave no token. A cached response is not used once its exit is no longer active. The browser must
not cache it at all (`Cache-Control: no-cache`): a video that has moved would get its old exit back.

Requests to YouTube that belong to no video (search, channels, images, the subscriptions job) leave
through any active exit. With an egress, `VIEWTUBE_PROXY_URL` is not used for YouTube.

## Streaming

The player sends `__egress` and `__trace` back with every stream request, and
`VideoplaybackService` sends the request through that exit. **A video's stream has to leave from the
address that opened it**, or YouTube sends no media. `__egress` is checked against the egress's
list, so it cannot be used to pick a proxy.

## An exit goes bad while a video plays

The stream proxy sees every response, so it notices this without the player (`exit-watch.ts` in
`core/videoplayback`). The player is not asked, because anyone could fake its report.

| Sign                                                                     | Counts as |
| ------------------------------------------------------------------------ | --------- |
| No answer from the exit within 5 seconds, or the connection fails        | failed    |
| YouTube answers with an error part, or asks for a reload in the 1st hour | failed    |
| Three samples in a row below 2 Mbit/s                                    | slow      |

A sample is 512 KB of media from one exit, from as many responses as that takes, also those the
player gave up on: on a slow exit it gives up on most and asks for a lower quality, so single
responses stay too small to measure. The samples are kept in Redis, so all workers fill them
together. Only the time spent waiting for the exit counts for the speed, so a viewer with a slow
connection does not make an exit look slow. The stop after about a minute is about the token, not the exit.

The exit is reported to the egress and gets no new videos. The video is **moved**: the next stream
request is answered with the two parts YouTube itself sends when a session has to be opened again
(`ump.ts`). The player then fetches the video again, which opens it on another exit, and goes on
from the same position.

- **An exit's failure is never passed on.** The player gives up after about 4 seconds of errors, but
  waits 10 seconds for an answer. So a failed request gets the reload instead of an error.
- **Audio and video must get the same new session.** Both are told to reload and both fetch the
  video again, so `PlaybackStore.openOnce` opens it once for both.
- **At most two moves per video in 10 minutes.** After that the stream is passed on as it is, so
  that a video that fails everywhere does not take exit after exit out of the pool.

`PlaybackStore` keeps this state in Redis, because the requests of one playback reach any cluster
worker.

## Events

With a minter or an egress configured, the server writes one JSON line per event to stdout and to
`viewtube-YYYY-MM-DD.jsonl` in `VIEWTUBE_EVENT_LOG_DIRECTORY` (default: `logs` in the base
directory), kept for `VIEWTUBE_EVENT_LOG_RETENTION_DAYS` (default 30). The containers write the same
format, so the three files sort into one timeline and one trace picks out one playback:

```bash
cat logs/*-2027-01-01.jsonl | grep '"trace":"k3Jd9xQ2pLmA"' | sort
```

| Event                          | When                                  |
| ------------------------------ | ------------------------------------- |
| `video.served`                 | Each `GET videos/:id`, cached or not  |
| `video.open`                   | A response that was built, not cached |
| `video.failover`               | Another exit while opening            |
| `exit.suspect`                 | An exit went bad while in use         |
| `video.move`                   | A video is told to open again         |
| `video.move-refused`           | It has moved too often                |
| `minter.state`, `egress.state` | A container became reachable or not   |
| `playback.report`              | The player says how a playback ended  |

**Events never carry anything about the viewer**: no address, no account, no session. Tokens are
logged as the first 12 hex characters of their SHA-256. `playback.report` is only logged; nothing
acts on it.
