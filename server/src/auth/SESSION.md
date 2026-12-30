# Concept for session management

## Parts

- Refresh token (long lived, 7 days)

  - Stored in DB
  - Used to generate new access token
  - Expires 7 days after it was last used, and at most 1 year after the login
  - Can be revoked (by deleting from DB)
  - New one saved to DB for every device (session)
  - Belongs to a user id, not to a username
  - Gets sent via Cookie

- Access token (short lived, 10min)
  - Not stored in DB
  - Contains the user id
  - Used to authenticate requests
  - Cannot be revoked
  - Gets sent via Cookie

## Login

### Receives

- Username
- Password

### Returns

- New refresh token
- New access token

## Password change

Deletes all other sessions of the user. The current session stays, but gets a new refresh token, so a stolen copy of the
old one stops working. Access tokens that were already issued work until they expire.

## Account deletion

Deletes all sessions of the user. Access tokens cannot be revoked, so every authenticated request looks up the user id
from the token, and is regarded as unauthenticated if that user no longer exists. A username can therefore be registered
again without giving the previous owner access.

## Request to public route

### Receives

- Access token?
- Refresh token?

If access token and refresh token are both present, the access token is validated.

If the access token is invalid, the refresh token is validated. If the refresh token is valid, the access token is refreshed, the ttl on the session is extended and the refresh token cookie is renewed for another 7 days, and the request is enhanced with user data and returned.
if the refresh token is invalid, the request is regarded as unauthenticated and returned without user data.

If the access token is valid, the request is enhanced with user data and returned.

If neither token are present, the request is regarded as unauthenticated and returned without user data.

### Returns

- Data (enhanced with user data if authenticated)

## Request to authenticated route

### Receives

- Access token

### Returns

- Authenticated data
- 401 if access token is invalid (e.g. expired)
