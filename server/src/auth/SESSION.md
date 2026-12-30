# Sessions

Logins are server-side sessions, managed by
[`@nestjs/authentication`](https://docs.nestjs.com/security/authentication). ViewTube adds:

| File                               | Purpose                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| `session/session-options.ts`       | Lifetimes, cookie attributes and trusted origins                                      |
| `session/mongo-session.store.ts`   | Stores sessions in the `user-sessions` collection                                     |
| `session/session-auth.provider.ts` | Loads the user of a session                                                           |
| `guards/session.guard.ts`          | Replaces the guard of the package, which cannot require a login everywhere at runtime |

| Term            | Meaning                                                                               |
| --------------- | ------------------------------------------------------------------------------------- |
| Session token   | 256 random bits. Only exists in the session cookie.                                   |
| Session cookie  | `__Host-sid` if `VIEWTUBE_SECURE` is set in production, otherwise `sid`               |
| Session id      | SHA-256 of the token, so a leaked database cannot be used to log in                   |
| Idle timeout    | A session ends 7 days after `lastActiveAt`, which is updated at most every 10 minutes |
| Absolute expiry | A session ends 1 year after the login (`expiresAt`), however active it is             |
| Metadata        | Name and type of the device                                                           |

| Event            | Effect                                                                               |
| ---------------- | ------------------------------------------------------------------------------------ |
| Login            | Creates a session and ends the one this browser had before                           |
| Logout           | Ends the session                                                                     |
| Device removed   | Ends its session                                                                     |
| Password change  | The current session gets a new token, so a stolen one stops working. All others end. |
| Account deletion | Ends all sessions                                                                    |

A session that ended is rejected from the next request on.

## Routes

| Decorator       | Without a valid session                               |
| --------------- | ----------------------------------------------------- |
| none            | Runs without `request.user`                           |
| `@Private()`    | 401                                                   |
| `@Public()`     | The session is never looked up                        |
| `@BypassAuth()` | Like `@Public()`, unless login is required everywhere |

If login is required everywhere, every route except `@Public()` answers with 401.

## Requests from other origins

The session cookie is ignored on writes (anything but `GET`, `HEAD` and `OPTIONS`) from another origin, and a login from
there gets a 403. `VIEWTUBE_CORS_ORIGIN` is the only exception. Without the `Sec-Fetch-Site` header, which browsers only
send over https and to localhost, the `Origin` header has to match `Host`. A reverse proxy in front of a plain http
instance must therefore not change `Host`.
