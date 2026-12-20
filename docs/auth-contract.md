# Auth contract

Three parts of an installation call the auth server: the deployer, through the Traefik configuration that it writes and through its panel; the media service; and the website. This page lists what they rely on.

An image update replaces the auth server but not the website of an existing installation. So a website made from an earlier template calls a newer auth server. Every item on this page must keep working for those websites. When a change cannot, change the callers in the same change and say which existing websites it breaks.

## Address

The auth server listens on `http://127.0.0.1:4100`, and only there. The deployer, the media service and the website's dev server use this address as it is written here, and the deployer gives it to the website as `AUTH_INTERNAL_URL`.

Traefik sends every request for a path under `/_auth`, on any host, to the auth server. It sends `/_auth/verify` only when the request comes from inside the container.

## Admin check: `GET /_auth/verify`

Traefik's `forwardAuth` calls `GET /_auth/verify?role=admin` before it lets a request reach the agent's interface, the panel or the preview. It sends the `X-Forwarded-Host`, `X-Forwarded-Proto` and `X-Forwarded-Uri` of the original request. Without `role`, any signed-in user passes.

| Answer | When | Effect |
| --- | --- | --- |
| `200` with `X-Auth-User-Id`, `X-Auth-User-Email` and `X-Auth-User-Role` | The session's user has the role and no longer needs to change the initial password | Traefik copies the three headers to the request it lets through. The panel records `X-Auth-User-Email` as the person who acted. `X-Auth-User-Role` is empty when the user has no role. |
| `302` to `/_auth/login?redirect=<path>` on the same host | No session | The person signs in on the auth server's page and comes back to the path |
| `302` to `/_auth/change-password?redirect=<path>` on the same host | The user still has the initial password | The person changes it and comes back to the path |
| `403` with a page | The forwarded host is not a configured host, or the user lacks the role | Traefik shows the page |

The auth server's own pages under `/_auth` exist for this check. The website has its own sign-in pages, as [ADR 0002](decisions/0002-give-the-website-its-own-sign-in-pages-over-the-auth-api.md) describes, so the website does not depend on the auth server's pages.

## Session lookup: `GET /_auth/api/get-session`

The website's server and the media service ask who the current user is on every request that needs a session. They call the auth server directly, not through Traefik, and send three headers of the browser's request: `Cookie`, `X-Forwarded-Host` and `X-Forwarded-Proto`. The auth server uses the host and the scheme to find the cookie that it issued for that host.

- A request whose forwarded host is not a configured host gets `400`. The website's dev server, which can receive a request without a public host, sends the preview host with `http`.
- The answer is `null` when there is no session. Otherwise it is a JSON object whose `user` has at least `id`, `email`, `name`, `role` and `mustChangePassword`.
- Better Auth's rate limit does not apply to this endpoint, because every page that needs a session calls it.

## Browser API: `/_auth/api/*`

The website's pages call the auth server from the browser, on the website's own origin, through Better Auth's browser client with the base path `/_auth/api` and the client of the Admin plugin. The starting website uses these calls:

- Email sign-in, sign-up and sign-out
- Password change, password reset request and password reset
- User update
- The Admin plugin's user list and role change

The website keeps the Better Auth client version that its template had. A Better Auth upgrade in the auth server must keep these endpoints and their requests and answers working for that older client.

The API enforces every rule about who may sign in or register, because a visitor can call it without the website's pages. While registration is closed, a sign-up gets `403` with the code `SIGNUP_DISABLED`. A password reset accepts as its target page only a path on the host of the request, and refuses any other target with the code `INVALID_REDIRECT`.

## Registration and recovery settings: `/_auth/settings`

`GET /_auth/settings` is public. It answers JSON with `signupEnabled` and `recoveryEnabled`. `recoveryEnabled` is true when the installation can send email, so a page can hide or explain password recovery. The website's server reads these values to choose which forms to show.

`POST /_auth/settings` changes `signupEnabled`. The website's admin page sends it from the browser. The auth server accepts it only when all of these hold:

- The body is JSON of the form `{ "signupEnabled": true }`, sent as `application/json`.
- The `Origin` header is the origin of the host that received the request, and `Sec-Fetch-Site`, when present, is `same-origin`.
- The session belongs to an admin.

It answers `200` with the stored value, in the same form as the body, or a `4xx` status with a JSON body that has a `message`.

New fields can be added to both answers. Removing or renaming a field breaks the websites that read it.

## User fields and roles

- `mustChangePassword` is true for the first admin and for an admin account that the auth server restores from the environment. A successful password change or reset clears it. While it is true, the website sends the user to its password change page, and the media service refuses the user's uploads.
- The Admin plugin stores the roles of a user as a comma-separated list in `role`. The roles are `admin` and `user`. The website and the media service split the list at the commas.
