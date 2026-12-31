# Microsoft Entra ID login runbook

Flowie supports a single Microsoft Entra tenant through the OAuth 2.0
authorization-code flow with PKCE. Microsoft supplies the identity and managed
profile fields; Flowie continues to issue its own short-lived access cookie and
rotating refresh session after the callback succeeds.

## App registration

Create a single-tenant app registration in the Microsoft Entra admin center.
Under **Authentication**, add this as a **Web** redirect URI:

```text
https://<public-api-host>/api/v1/auth/microsoft/callback
```

Create a client secret with an operational expiry and record its expiry in the
deployment secret-management process. Under Microsoft Graph delegated
permissions, grant `User.Read`. Flowie uses it to read `/me` and the signed-in
user's 240 px profile photo. Signing in needs no application permission.

### Company directory search (optional)

On a request portal, people can send a request for a colleague chosen from the
company directory. Flowie searches as the application, with a token that stays
on the server, so this needs one more Microsoft Graph permission:

- Type: **Application**, not delegated.
- Name: `User.Read.All`. This is the least privileged application permission
  Microsoft lists for [`GET /users`](https://learn.microsoft.com/en-us/graph/api/user-list);
  `User.ReadBasic.All` is listed only as a delegated permission.
- An administrator must select **Grant admin consent**.

It uses the same app registration and client secret; there is nothing to set in
the environment. The permission lets the application read every user profile in
the tenant. Flowie requests only the ID, display name, email, login name,
account state and account type, and shows only the names and emails of active
internal accounts. Without the permission the portal says that the directory
cannot be searched, and people can still send requests for themselves.

Microsoft documents the underlying security requirements in its
[authorization-code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow),
[ID token claims reference](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference),
and [profile photo API](https://learn.microsoft.com/en-us/graph/api/profilephoto-get?view=graph-rest-1.0).

## CT107 environment

Set these server-side values before deployment:

```dotenv
APP_URL=https://<public-web-host>
AUTH_COOKIE_SECURE=true
ADMIN_EMAIL=<existing Flowie user email>
AZURE_AD_TENANT_ID=<tenant GUID>
AZURE_AD_CLIENT_ID=<application/client GUID>
AZURE_AD_CLIENT_SECRET=<client secret value>
AZURE_AD_REDIRECT_URI=https://<public-api-host>/api/v1/auth/microsoft/callback
```

Never expose the client secret through a `NEXT_PUBLIC_*` variable or commit it.
The redirect URI must exactly match the Web redirect URI in the app
registration. `APP_URL` is the trusted destination used after the API callback.

When all four `AZURE_AD_*` values are configured, Microsoft is the only sign-in
method. The login page hides email/password, registration and password-reset
links; their API endpoints reject requests, including pending password MFA
challenges. Provider discovery failures show a retry state rather than exposing
the password form. Confirm Entra sign-in works before enabling this configuration
on CT107; there is no separate password fallback while it is enabled.

`ADMIN_EMAIL` is case-insensitive and is evaluated on every authenticated API
request. It is the only source of platform administrator access; the Admin
Panel cannot promote another account. Keep it set to an active account and
change the environment value to transfer platform administration.

## Identity and profile behavior

- Flowie validates the configured tenant and stores the immutable Entra tenant
  ID plus object ID as the provider account key.
- On the first login, an existing Flowie account with the same normalized
  email is linked if it is not already linked to another Microsoft identity;
  otherwise Flowie creates the user and a default workspace. Linking preserves
  the user ID, work, memberships, roles and preferences, removes the local
  password/identity, invalidates pending password challenges and revokes existing
  browser sessions. The successful callback creates a new Microsoft session,
  with MFA still required when configured.
- Later logins resolve only through the immutable provider key. Display name
  and email are refreshed from Microsoft Graph on every Entra login. Email
  collisions with another Flowie user are rejected rather than merging users.
- Synchronization occurs when each person signs in. This does not import the
  entire Entra directory. A request sent for a colleague who never signed in
  creates an account for that one person, under the same tenant ID and object
  ID key, so their first sign-in opens it. Until then it can open nothing but
  that portal.
  Invitation search lists existing active Flowie users, so a new Entra user
  must sign in once, or have been sent a request for, before appearing in that list. Only workspace owners and
  admins can search it; current members and pending invitations are excluded.
- The Microsoft profile photo is copied into Flowie's object storage. A
  temporary photo download/storage failure keeps the last successful photo;
  an authoritative Graph 404 clears it.
- Microsoft-managed users cannot change their name or profile photo through UI
  or API. Title, username, and timezone remain personal Flowie fields.
- Suspended or disabled Flowie users cannot regain access by signing in through
  Microsoft.

## Production verification

Before pushing to `main`:

1. Back up PostgreSQL and configure the environment values above.
2. Verify the client secret has sufficient lifetime and the redirect URI uses
   the production API host.
3. Build the API and web production images and confirm the Compose `migrate`
   dependency still completes before API and worker startup.

After deployment:

1. Confirm `/readyz` and `GET /api/v1/auth/providers` report a healthy API and
   enabled Microsoft provider.
2. Sign in with a non-admin tenant account and verify workspace access, name,
   avatar, and profile-field locks.
3. Sign in with the exact `ADMIN_EMAIL`, open the workspace switcher, and enter
   the Admin Panel. Verify a different user receives HTTP 403 for admin APIs.
4. Verify password login, registration and recovery return HTTP 403, the login
   page shows only Microsoft sign-in, and Microsoft refresh-token rotation works.
5. Tag the release only after that exact commit is verified on CT107.

Removing the Entra configuration restores local sign-in only for accounts that
still have a password. Accounts already converted to Microsoft remain managed
by Microsoft and do not regain their removed passwords.
