# Browser sessions, personal history and credential inventory

This is the implemented session foundation for NEXT-07. Authenticator MFA is a
separate remaining gate in `account-security-design.md`; this change does not
enroll accounts or claim that MFA is active in production.

## Session behavior and upgrade

Access JWTs include `sid`, account authentication version, an access-only purpose,
issuer `flowie` and audience `flowie-web`. Protected HTTP requests query the
session/account binding, active account status, expiry and revocation. JWT
signature/expiry alone cannot keep a revoked device signed in. Logout also
revokes a valid access-cookie session if its refresh cookie is absent.

Refresh rotates the secret under account-then-session row locks and keeps the
device ID, original creation time and authentication proof. Concurrent uses of
one secret have one winner. Fresh password sessions record their actual proof
instant; legacy and Microsoft sessions without a verified provider authentication
instant retain unknown proof time. A refresh never makes unknown/old proof fresh.

Apply `20261015140000_account_security_history` before API startup. It adds history
and session metadata without inventing authentication times for existing rows.
Old unbound access JWTs are rejected; a valid pre-upgrade refresh cookie can
obtain the new token format through the existing browser refresh-and-retry flow.
Clients that keep only an old access token must sign in again. No database-wide
authentication-version bump or direct production DDL is used.

Idle notification sockets recheck token expiry, session/account status and
workspace access within 15 seconds. Local sign-out/revocation closes that user's
local sockets; unaffected devices reconnect. Periodic checks cover other API
processes. Socket messages are bounded so heartbeat flooding cannot turn every
message into a database authorization query. HTTP revocation is effective on the
next request; already authorized in-flight domain operations are not canceled.

## Management APIs and retention

`/api/v1/account-security/sessions`, `/events` and `/credentials` page the current
account's records with actor/filter-bound signed cursors. Responses are private
and no-store, never return token/hash values, and do not require ownership of a
workspace merely to manage one's own account. Event history covers the last
30 days; no pre-upgrade login history is reconstructed. IP addresses describe
the server-observed request peer and user-agent values are bounded client
reports, not a verified physical-device identity.

Existing `/auth/sessions/{id}` and `/auth/sessions` revocation endpoints now use
the shared bound-session service. A device cannot revoke another account's
session or revoke its own current session through the other-device action.
Sign out handles the current device. Revocations produce personal security events.

Credential inventory combines owned scoped MCP connections and retired personal
API keys. Workspace names/IDs are hidden after membership loss, while the owner
can still revoke the credential and prevent access returning on a later grant.
MCP token scopes and current per-tool/entity authorization remain unchanged.

The current Python API has never authenticated legacy personal API keys. New
issuance now returns 410 and directs callers to scoped AI connections. Existing
key records remain visible/revocable rather than pretending to create another
usable authentication scheme. Token rotation, workspace grants and browser
sessions are separate controls; revoking a browser does not revoke every MCP
credential automatically.

Bounded maintenance deletes security events after 30 days and sessions more
than 30 days beyond expiry/revocation. Password sign-in records success/failure
for known accounts and applies hourly limits: `AUTH_LOGIN_ACCOUNT_LIMIT=20`,
`AUTH_LOGIN_IP_LIMIT=300`. Review the IP limit for shared corporate networks.
The isolated loopback UI harness raises its own synthetic-test limits; production
does not inherit that override. Use secure cookies and HTTPS on CT107.

## Signing in to the phone app

The phone app never sees a password or a browser cookie (DTD-2462). It opens
`/auth/app` in the phone's own browser; that page names the signed-in account and
always asks. "Allow" posts a form to `/api/v1/auth/app/codes`, which redirects to
the fixed address `flowie://signed-in` with a code. The app exchanges the code at
`/api/v1/auth/app/token` for a row of its own in `sessions`.

- A code lives 60 seconds, works once and is stored as a hash in
  `app_sign_in_codes`. It is spent before anything else is checked, so a wrong
  PKCE verifier ends it too. It also dies with the browser session that allowed
  it, and with a locked account or a changed `auth_version`.
- The form is refused unless its `Origin` is the origin of `APP_URL`, so that
  variable must be the address people open.
- The new session copies how and when the browser session was proven, including
  the second factor. Afterwards the two are independent: each can be signed out
  or revoked alone.
- `/auth/refresh` and `/auth/logout` take `{"refreshToken"}` in the body for the
  app; the answer then carries the tokens in its body and never touches cookies.
- For each refresh the app makes 32 random bytes, keeps them before it asks, and
  sends them as `attempt` (DTD-2471). If the answer is lost it sends the same token
  with the same `attempt`, however late, and gets the same new token, so a session
  never has two that work. Any other use of an old token revokes the whole session
  and shows in the history: somebody else may hold a copy. Browser sessions have no
  second use. Signing out works with any true token of the session.
- These tokens are computed with `AUTH_JWT_SECRET` from the session and the number
  of its refreshes, and only hashes are stored. After that secret is changed the
  newest token still works once; older ones are refused.
- PKCE stops another app that catches the code. It cannot tell which app opened
  the page, which is why the page always asks.

## Addresses behind a reverse proxy

Behind a proxy, every request reaches the API from the proxy, so the API records
the proxy's address for everyone until it is told which proxy to believe. That
address is used by the device list, the sign-in history and the hourly limits
per address. `FORWARDED_ALLOW_IPS` names the proxies, as comma-separated
addresses or networks. The default, `127.0.0.1`, ignores `X-Forwarded-For` from
anywhere else.

1. Sign in through the proxy and open Settings → Security. If devices on
   different networks all show one address, that is the address at which the API
   sees the proxy. With Docker it is often the gateway of the API's network, not
   the address of the proxy's machine.
2. Before setting anything, make sure only the proxy can reach the API's port.
   Compose publishes it on the host, and a caller who uses it directly can arrive
   from the same gateway address as the proxy. Once that address is trusted, such a
   caller chooses the address the API records. Close the port to everyone but the
   proxy first, and check from another machine that it no longer answers.
3. Set `FORWARDED_ALLOW_IPS` to the address from step 1. With several proxies in a
   row, name every one of them.
4. Apply it with `docker compose --profile app up -d api`. No image is rebuilt.
5. Sign in again from two networks and check that the new sessions show two
   addresses. Older sessions keep the address they were recorded with.

- Never use `*` or `0.0.0.0/0`: the API would then believe whatever address a
  caller claims.
- Name only an address that nothing but the proxy calls from.
- The proxy must add the caller's address, as `$proxy_add_x_forwarded_for` does in
  `sub-path-deployment.md`.
- The address can change when Docker creates its network again. The API then
  ignores the header, as it does by default, until the setting is corrected.

Browsers call the API directly; the web server never calls it for them, so the
proxy in front of the API is the only one that matters.

## Local checks

Integration tests verify live-token revocation, ownership, concurrent refresh,
legacy-cookie upgrade, preservation of unknown proof times, access-only logout,
idle-socket revocation, 107-entry history/credential pagination, cross-account
metadata isolation and lost-workspace revocation. Upgrade tests seed a session
before migrations and retain its LEGACY/unknown proof state. Browser evidence
and actual production deployment are tracked separately.
