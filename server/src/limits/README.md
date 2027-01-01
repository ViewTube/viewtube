# Limits for visitors

One visitor can't use up the server or its access to YouTube. The admin chooses a level in the admin
panel or during setup (`visitorLimit`): off, 1x, 2x, 5x (default) or 10x. It multiplies
`VISITOR_LIMITS` in `shared/src/limits.ts` and applies at once.

## Who counts as one visitor

- **An account**, wherever it is used from.
- **An IP address**, for guests. An IPv6 address counts as its /64.
- Pages, images and search suggestions are always counted by address, because their routes don't look
  up the session.

Behind a reverse proxy, the address comes from `X-Forwarded-For`. **If the proxy doesn't send it, all
guests look like one visitor** and share one limit. Only proxies with a private address are trusted.

## What is counted

| Kind                       | Counts                                                                |
| -------------------------- | --------------------------------------------------------------------- |
| `videos`                   | Different videos. The same one is free for an hour.                   |
| `dislikes`, `skipSegments` | The same, each on its own                                             |
| `searches`                 | Searches and "Show more"                                              |
| `lists`                    | Channels, playlists and comments                                      |
| `streamedBytes`            | Video data. Over the limit, all streams together get 2 Mbit/s.        |
| `pages`                    | Pages rendered on the server, except for the container health check   |
| `registrations`            | Accounts created from an address                                      |
| `subscriptions`            | Channels subscribed to, so an import counts as many                   |
| `transfers`                | Data exports and profile image uploads                                |
| `other`                    | Every other api route, so a new one is limited without doing anything |

`@Limit('<kind>')` on a controller or route picks the kind. A visitor can also have 10 streams at once
per level. More wait for up to 8 seconds, because the player gives up if it is refused.

Two things apply at every level, also when the limits are off:

- 5 password attempts a minute and 20 an hour.
- Searches on YouTube are spread out for the whole server: 3 at once, then one every 2 seconds.
  After 20 seconds of waiting, the answer is 503.

## At the limit

The answer is 429 with `Retry-After` and a message for the visitor. The client adds a "Learn more" link
to `LIMITS_HELP_URL`. Refused requests don't count.

## Counters

They are in Redis, so they are shared by all processes. Only the number of streams and their speed are
per process. The keys contain a hash with a secret that changes at every start, so Redis never holds an
address or what someone watched, and a restart resets all counters.

Without Redis, nothing is refused.
