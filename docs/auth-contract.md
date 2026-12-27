# Auth contract

Three parts of an installation call the auth server: the deployer, through the Traefik configuration that it writes and through its panel; the media service; and the website. This page lists what they rely on.

An image update replaces the auth server but not the website of an existing installation. So a website made from an earlier template calls a newer auth server. Every item on this page must keep working for those websites. When a change cannot, change the callers in the same change and say which existing websites it breaks.

## Address

The auth server listens on `http://127.0.0.1:4100`, and only there. The deployer, the media service and the website's dev server use this address as it is written here, and the deployer gives it to the website as `AUTH_INTERNAL_URL`.

Traefik sends every request for a path under `/_auth`, on any host, to the auth server. It sends `/_auth/verify` only when the request comes from inside the container. For the preview host, it asks for the preview pass first, except on `/_auth/preview/enter`.

## Two sets of accounts

The website and the preview have separate accounts, each in its own database, with its own signing secret and its own registration setting. [ADR 0005](decisions/0005-give-the-preview-accounts-of-its-own.md) gives the reasons.

The auth server chooses the set by the host of the request, from `X-Forwarded-Host`: the preview host has the preview's accounts, and the app and agent hosts have the website's. So every item on this page that reads or changes an account does it in the set of that host. The two checks for Traefik are the exception: they always use the website's accounts, because they decide who can open the agent, the panel and the preview.

A caller that acts for the preview must send the preview host, as the website's dev server does. If it sends another host, it acts on the accounts of the website.

## Admin check: `GET /_auth/verify`

Traefik's `forwardAuth` calls `GET /_auth/verify?role=admin` before it lets a request reach the agent's interface or the panel. It sends the `X-Forwarded-Host`, `X-Forwarded-Proto` and `X-Forwarded-Uri` of the original request. Without `role`, any signed-in user passes.

| Answer | When | Effect |
| --- | --- | --- |
| `200` with `X-Auth-User-Id`, `X-Auth-User-Email` and `X-Auth-User-Role` | The session's user has the role and no longer needs to change the initial password | Traefik copies the three headers to the request it lets through. The panel records `X-Auth-User-Email` as the person who acted. `X-Auth-User-Role` is empty when the user has no role. |
| `302` to `/_auth/login?redirect=<path>` on the same host | No session | The person signs in on the auth server's page and comes back to the path |
| `302` to `/_auth/change-password?redirect=<path>` on the same host | The user still has the initial password | The person changes it and comes back to the path |
| `403` with a page | The forwarded host is not the app host or the agent host, or the user lacks the role | Traefik shows the page |

The auth server's own pages under `/_auth` exist for this check. The website has its own sign-in pages, as [ADR 0002](decisions/0002-give-the-website-its-own-sign-in-pages-over-the-auth-api.md) describes, so the website does not depend on the auth server's pages.

## Preview check: `GET /_auth/verify/preview`

Traefik's `forwardAuth` calls this address before it lets a request reach the preview, with the same three headers. It looks for the preview pass, not for a session, so the website in the preview can be used signed out or as any user. [ADR 0004](decisions/0004-open-the-preview-with-a-pass-that-is-not-the-website-session.md) gives the reasons.

| Answer | When |
| --- | --- |
| `200` without identity headers | The pass is genuine, and the session behind it is open and belongs to an admin who no longer needs to change the initial password |
| `302` to `/_auth/preview/open?redirect=<path>` on the agent host | Any other request for the preview host |
| `403` with a page | The forwarded host is not the preview host |
| `503` | The auth server could not load the preview's accounts when it started. It then gives this answer to every request for the preview host. |

Two addresses give the pass to a browser:

1. `GET /_auth/preview/open` on the agent host makes the same check as `/_auth/verify?role=admin`. For an admin, it answers `302` to `/_auth/preview/enter` on the preview host, with a code that works once and for one minute.
2. `GET /_auth/preview/enter` on the preview host trades the code for the pass and answers `302` to the path. With a code that is not valid it gives no pass, so the preview check starts again.

The agent host and the preview host must have the same scheme and port, because the auth server takes both from the request.

The pass is the cookie `obrador_preview_pass`, with the prefix `__Host-` over HTTPS. It holds the id of the admin's session on the agent host, signed. It stops working when that session ends, and it opens nothing but the preview.

## Session lookup: `GET /_auth/api/get-session`

The website's server and the media service ask who the current user is on every request that needs a session. They call the auth server directly, not through Traefik, and send three headers of the browser's request: `Cookie`, `X-Forwarded-Host` and `X-Forwarded-Proto`. The auth server uses the host and the scheme to find the cookie that it issued for that host. The name of the cookie depends on the scheme and on `COOKIE_DOMAIN`. The preview host has a session cookie of its own, with another name, which `COOKIE_DOMAIN` does not extend to the other hosts. So callers must send the whole `Cookie` header and must not look for a cookie by its name.

- A request whose forwarded host is not a configured host gets `400`. The website's dev server, which can receive a request without a public host, sends the preview host with `http`.
- The answer is `null` when there is no session. Otherwise it is a JSON object whose `user` has at least `id`, `email`, `name`, `role` and `mustChangePassword`.
- Better Auth's rate limit does not apply to this endpoint, because every page that needs a session calls it.
- A session ends 6 to 7 days after its last use. A lookup counts as use and extends the session in the database to 7 days, at most once a day. The browser keeps the cookie for 400 days, so callers do not need to pass a new cookie on to it. The lookup's answer can have a `Set-Cookie` header, which callers can ignore.

## Browser API: `/_auth/api/*`

The website's pages call the auth server from the browser, on the website's own origin, through Better Auth's browser client with the base path `/_auth/api` and the client of the Admin plugin. The starting website uses these calls:

- Email sign-in, sign-up and sign-out
- Password change, password reset request and password reset
- User update
- The Admin plugin's user list, with its search by email, its order by creation date, its `limit` and `offset`, and the `total` of users that match
- The Admin plugin's role change
- The Admin plugin's block (`ban-user`), unblock (`unban-user`) and deletion (`remove-user`) of a user

The website keeps the Better Auth client version that its template had. A Better Auth upgrade in the auth server must keep these endpoints and their requests and answers working for that older client.

The API enforces every rule about who may sign in or register, because a visitor can call it without the website's pages. While registration is closed, a sign-up gets `403` with the code `SIGNUP_DISABLED`. A password reset accepts as its target page only a path on the host of the request, and refuses any other target with the code `INVALID_REDIRECT`.

When the installation can send email, a new account has no session until its address is verified, so the answer to a sign-up has `token: null`. A sign-up with an address that already has an account gets the same answer, and the auth server tells the owner of the address in an email. A page must not say that the account was created, because it cannot know.

While an admin still has an initial or temporary password, every call of the Admin plugin gets `403` with the code `PASSWORD_CHANGE_REQUIRED`.

Blocking or deleting a user ends all of the user's sessions, so the next session lookup answers `null`. A blocked user who signs in with the right password gets `403` with the code `BANNED_USER`. The Admin plugin refuses with `400` when admins try to block or delete their own account.

Deleting a user removes only the account and its sessions. The website deletes its own data about the user, and the user's photo in the media service, before it calls `remove-user`.

## Temporary password: `POST /_auth/users/<id>/temporary-password`

The website's admin page sends this request, without a body, from the browser. The auth server generates a random password for the user, ends all of the user's sessions and sets `mustChangePassword`. A user who only had a social account gets a password too. A blocked user stays blocked.

It answers `200` with `{ "temporaryPassword": "<password>" }`. The auth server stores only the hash and does not log the password, so this answer is the only place where it can be read.

The `Origin`, `Sec-Fetch-Site` and admin rules of `POST /_auth/settings` below also apply here. A refusal is a `4xx` status with a JSON body that has a `message`:

| Status | When |
| --- | --- |
| `400` | The user is the admin who sent the request |
| `401` | No session |
| `403` | The request comes from another origin, the session does not belong to an admin, or the admin must still change the password |
| `404` | The user does not exist |

The Admin plugin's own `set-user-password` does not end the sessions or set `mustChangePassword`, so the website does not use it.

## Registration and recovery settings: `/_auth/settings`

`GET /_auth/settings` is public. It answers JSON with `signupEnabled` and `recoveryEnabled`. `recoveryEnabled` is true when the installation can send email, so a page can hide or explain password recovery. The website's server reads these values to choose which forms to show. It sends the same headers as in the session lookup, because the website and the preview each have their own `signupEnabled`.

A request that names no known host gets the values of the website. A website made from an earlier template sends no host here, so its pages in the preview show the website's `signupEnabled`. The auth server still applies the preview's own setting to a sign-up there.

`POST /_auth/settings` changes `signupEnabled`. The website's admin page sends it from the browser. The auth server accepts it only when all of these hold:

- The body is JSON of the form `{ "signupEnabled": true }`, sent as `application/json`.
- The `Origin` header is the origin of the host that received the request, and `Sec-Fetch-Site`, when present, is `same-origin`.
- The session belongs to an admin who no longer needs to change the password.

It answers `200` with the stored value, in the same form as the body, or a `4xx` status with a JSON body that has a `message`.

New fields can be added to both answers. Removing or renaming a field breaks the websites that read it.

## User fields and roles

- `mustChangePassword` is true for the first admin, for an admin account that the auth server restores from the environment, and for a user whose password an admin reset. A successful password change or reset clears it. While it is true, the website sends the user to its password change page, the media service refuses the user's uploads, and the auth server refuses to let an admin administer accounts or settings.
- `banned` in the user list is true while a user is blocked.
- The Admin plugin stores the roles of a user as a comma-separated list in `role`. The roles are `admin` and `user`. The website and the media service split the list at the commas.

## Test accounts of the preview

An installation with a preview has two accounts in the preview's set, which the auth server creates at its start when they do not exist:

| Id | Email | Role |
| --- | --- | --- |
| `test-user` | `user@preview.test` | `user` |
| `test-admin` | `admin@preview.test` | `admin` |

The ids and emails are the same in every installation. The passwords are random, and the preview's database keeps them readable next to the accounts.

The auth server answers about them only on the Unix socket `/run/obrador/auth/auth.sock`, which only the user of the services can open. The deployer calls it for the `obrador` command and for the panel:

| Request | Effect |
| --- | --- |
| `GET /test-accounts` | Returns the two accounts |
| `POST /test-accounts/reset` | Deletes every account of the preview, creates the two again with new passwords and returns them |

When the auth server cannot load the preview's accounts at its start, it does not open the socket.

Both answer `200` with `{ "accounts": [{ "id", "role", "email", "password" }] }`. The passwords are the ones that the auth server created. If somebody changes one in the preview, it stays changed until a reset.
