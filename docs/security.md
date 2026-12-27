# Security

The agent's interface gives remote code execution by design: whoever gets in can change the app and publish it. Obrador limits that risk with three barriers.

1. Only admins reach the agent.
2. The agent cannot reach the stable plane (the proxy, the auth server, the media service and the deployer) or the production data.
3. Everything the agent publishes goes through the deployer.

## Threats and mitigations

| Threat | Mitigation | What remains |
| --- | --- | --- |
| A stranger reaches the agent | Traefik's `forwardAuth` requires role `admin`, and T3 Code has its own device pairing, which the panel completes for a signed-in admin | A compromised admin account controls the app |
| The agent changes the proxy, the auth server, the media service or the deployer | Separate Unix users. Their code and configuration belong to `root` or `obrador`. The `obrador` CLI is the only way in. | They share a kernel and a container, so a local privilege escalation breaks the barrier |
| The agent reads production secrets or data | The environment files and database files belong to other Unix users. The agent can only open the development database. | The code that the agent writes runs in production with access to that data |
| A malicious or induced change reaches production | `approve` mode: an admin reviews the diff before it is published | In `auto` mode, no person reviews the change. In `approve` mode, the preview still runs unreviewed code in the admin's browser, and an agent that acts as an admin can approve its own release. |
| The agent follows instructions hidden in a web page or a package | The same barriers. The damage is limited to the workspace and to what the agent publishes. | There is no filter on outbound network traffic. The agent can also act as an admin who uses it, as the last section explains. |
| A migration destroys data | Automatic backup before migrating, the backward-compatibility rule, and restore from the panel | After a restore, the website no longer has the data written after the backup. The deployer keeps that data in a backup of its own |
| A broken release takes the site down | Health check before the traffic switch, the previous release stays up, and rollback | Errors that the health check does not detect |
| A broken app locks the admin out | The auth server and the agent do not depend on the app, and the maintenance page links to the panel | None known |
| A normal user becomes admin | Roles live in the auth database, which the app's server and the agent's processes cannot open | An admin can promote anyone, and so can the app's code while it runs in an admin's browser |

## How the barriers are built

**Unix users.** Traefik, the auth server, the media service and the deployer run as `obrador`. The agent, its builds and the live preview run as `agent`. Releases run as `app`. Only `obrador` can use `sudo`, and only to run commands as `app` or `agent`.

**Agent code never runs as the deployer.** Install, quality gate and build run as `agent` with the development environment. The release, the production variable check and the migrations run as `app`. The agent writes the migration SQL, and SQLite's `ATTACH` would let that SQL open any file that its process can read. So migrations run as a user that can reach only the production database. The deployer itself runs only its own fixed statements: backups of the auth database and the media index, the integrity check of a restore and a read-only count of stored images.

**The deployer never opens the production database itself.** The app owns that directory, so its code can replace the database with a symbolic link, for example to the auth database. A process of user `app` therefore creates the database, checks for pending migrations and copies the data for a backup, and that user cannot read the other databases. The deployer reads only the finished copy, and refuses it if it is a link. A restore unpacks and checks the backup in `/data/backups`, which the app cannot reach, and then moves the file into place.

**The build directory is untrusted input.** The deployer never reads the build directory itself, because the agent could replace a file with a symbolic link to a secret between a check and the read. Instead, the agent's own `tar` packs `.output` and `drizzle`, and the deployer unpacks only that archive. It accepts nothing else, never follows symbolic links, refuses any link under `drizzle/`, and sets every file mode itself.

**The download of the code is also untrusted input.** When an admin downloads the code from the panel, git runs as `agent`, because the agent can change the configuration of its repository and git can run commands from it. The deployer opens the finished zip only if it is a regular file with one link and at most 1 GB, so the agent cannot replace it with a link to a secret. The deployer sends the zip without unpacking it. The agent's socket does not offer this download.

**Secrets stay out of process arguments.** Any user in the container can read `/proc/<pid>/cmdline`. So the token for `git push` travels in environment variables, and each service starts with only the variables that it needs. The agent's process does not inherit the admin password, the auth secret or the git token.

**Database files.** Each database is a SQLite file in its own directory. The two databases of accounts, for the website and for the preview, belong to `obrador`, the production database to `app` (with `obrador` in its group), and the development database to `agent`. The media indexes belong to `obrador`. The agent cannot open any of them except the development database. Migrations reach production only through a deploy.

**Network.** Every internal server listens on `127.0.0.1`. Only Traefik listens on the public interface. `/_auth/verify` is reachable only from inside the container.

**Deployer socket.** `/run/obrador/deployer.sock` accepts connections from `obrador` and `agent` only. It offers only the commands of the `obrador` CLI and logs each call. It never returns production values.

**Panel.** The panel is reached only through Traefik, behind the admin check. Every process in the container can connect to the panel's loopback port, so the panel does not trust `Host` or `Origin` alone. After the admin check, Traefik adds a header with a random token that only Traefik and the deployer know, and the panel refuses any request without it. The deployer creates a new token at each start and writes it only to the Traefik dynamic configuration, which other users cannot read. State-changing requests must use `POST`, with one exception: `GET /_obrador/agent`, which can create a one-time pairing link. It is a `GET` because the website links to it. A page on another site can send an admin's browser there, but that only gives the admin's own browser access to the agent, and the page cannot read the pairing link. From another site, a browser can send a `POST` only with the content types of a form, and the panel refuses such a request unless the browser marks it as same-origin with `Sec-Fetch-Site`, or its `Origin` matches `AGENT_HOST`. The panel always shows the deploy mode, with a caution sign while it is `auto`, and shows a warning while `AGENT_GATE` is `pairing`. Only the panel can change the deploy mode. The agent's CLI cannot. Only the panel can stop and start the agent. The file that keeps the agent stopped is in a directory that the agent cannot write. Stopping the agent frees memory and is not a security barrier: the preview still runs the agent's code when someone opens it. Only the panel can take the website offline and put it online, and the file that keeps it offline is in that same directory. So neither a deploy nor a rollback opens a website that an admin closed.

The panel shows text that the agent wrote, such as diffs and logs. It escapes that text, and its content security policy lets the browser run only the panel's own script, which the policy names by its hash. The policy does not allow scripts from the panel's own origin, because the agent's interface has the same origin. The script asks for the current state every few seconds, and each request passes the admin check. The reasons are in [ADR-0007](decisions/0007-keep-the-panel-current-with-components-in-the-browser.md).

**Media service.** Traefik sends `/_media` on the app host to the media service without an admin check, so the media service checks each request itself:

- Image files and `GET /_media/api/limits` need no session. On the app host they are public. On the preview host, Traefik asks for the preview pass first, as for the rest of that host.
- Listing images, uploading, reading one image's record (`GET /_media/api/images/:id`) and deleting need a session from the auth server. Uploads and deletes must also come from a page of the same origin. The media service never approves a CORS preflight, so a page on another site can send such a request only with the content types of a form. The media service refuses that request unless the browser marks it as same-origin with `Sec-Fetch-Site`, or its `Origin` is the origin of the host that received it. A user who must still change the password cannot upload.
- Users manage only their own images. An admin can read the record of any image, use any image in the app, and delete any image. Only an admin can list the images of all users.
- The app host uses the production store and the preview host the development store. Any other host is refused, so preview uploads never reach the website.

**Agent and preview hosts** send `X-Robots-Tag: noindex`, and so does the panel. With `AGENT_GATE=pairing`, the agent host does not send it.

**Preview access.** The preview host opens only with a preview pass, and the auth server gives the pass only after it finds an admin's session on the agent host. The pass is a signed, `HttpOnly` cookie of the preview host. It names the admin's session, and the auth server checks that session and the role on every request, so a sign-out, a block or a lost role closes the preview. The code that carries the admin from one host to the other works once and expires after a minute. The previewed code can read the pass. With it, someone can open the preview until the admin's session ends, but cannot reach the agent, the panel or the admin's account.

From outside, every address of the preview host needs the pass, including the auth server and the media service on that host. The only exception is `/_auth/preview/enter`, the address that gives the pass. Behind a platform's proxy, Traefik trusts `X-Forwarded-Host`, and a client can send that header itself. So Traefik also asks for the pass when only that header names the preview host.

**Accounts of the preview.** The preview has its own accounts, in a separate database with a separate signing secret, and the auth server chooses the set by the host of the request. The agent can read the passwords of the preview's test user and test admin. Those accounts open nothing outside the preview: the check for the agent host and the panel always uses the website's accounts, and refuses a request that names the preview host. The media service also uses a separate store for the preview. The auth server gives the passwords only on a Unix socket in a directory that belongs to `obrador`, and the agent gets them through the `obrador` command. The reasons are in [ADR-0005](decisions/0005-give-the-preview-accounts-of-its-own.md).

**First admin.** The admin must change the initial password from `ADMIN_PASSWORD` at the first sign-in. Until then, the agent host redirects to the change-password page, and the auth server refuses the admin's requests to administer accounts or to change the registration setting.

**Temporary passwords.** When an admin resets a user's password, the auth server generates the new one, ends the user's sessions and marks the password as one to change. The auth server's admin check, its administration of accounts and settings, the website's pages for signed-in users and the media service's uploads all refuse the user until then. The password goes only to the admin's browser, in one answer that is not logged or cached. As with every page of the website, code that the agent wrote runs in that browser.

**Sessions.** A session ends 6 to 7 days after its last use, and the auth database decides that. The browser keeps the session cookie for 400 days, but the cookie of an ended session opens nothing. Whoever keeps using a session stays signed in, also with a copied cookie. The session then lasts until the user signs out of it, changes or resets the password, or is blocked or deleted.

**Blocked and deleted users.** Every request looks the session up in the auth database, so a block, a deletion or a reset takes effect on the next request. A connection that is already open, such as the agent's WebSocket, is not checked again.

## Choices that weaken the defaults

| Setting | Effect |
| --- | --- |
| Deploy mode `auto` (default) | Nothing stops the agent from publishing. Its guide tells it to publish only when the admin asks, but that is an instruction that the agent can ignore. Switch to `approve` in the panel when the app has real users. |
| `AGENT_GATE=pairing` | Removes the admin sign-in in front of T3 Code so that T3 Code's native apps can connect. Only T3 Code's pairing protects the agent. |
| `TLS_MODE=off` (default) | Traefik trusts the `X-Forwarded-*` headers that it receives, because it expects a platform proxy in front of it. Do not expose port 8080 directly to the internet in this mode. The same is true of a [door](architecture.md#services), which trusts those headers too. |

## Known limits

- The auth server limits sign-in attempts for each client address, which it finds by skipping the trusted proxies in `X-Forwarded-For`. By default it trusts private addresses. Behind a proxy with a public address, or for clients with private addresses, several clients share one limit until `TRUSTED_PROXIES` names the proxies or `CLIENT_IP_HEADER` names a header that carries the client address. The proxy in front must overwrite that header, because otherwise a client can choose its own address. See [operations.md](operations.md#proxies-in-front-of-the-appliance).
- The limit is 3 sign-in attempts in 10 seconds for the accounts of the website, and 30 for the accounts of the preview, so that somebody can test with several of them. The preview's accounts open nothing outside the preview.
- The sign-up switch covers email sign-up and the first sign-in with a social account. It does not affect users that an admin creates.
- There is no filter on the agent's outbound network traffic.
- The media service, not the app, handles uploaded images. It decides the type from the file's bytes, accepts only raster images (JPEG, PNG, WebP, GIF and AVIF), and re-encodes every upload, which drops metadata such as location. It serves files with `nosniff` and a sandboxing content security policy, so an upload cannot run script on the website's origin. The backups contain the media index of the website but not the image files.
- All Unix users share the container's loopback interface, and nothing stops `agent` from listening on a port. If the auth server, the deployer or the media service is down, the agent could take its port (4100, 4200 or 4400) and answer in its place. It could also take a release port (5000 to 5099) and receive the app's traffic. The services do not prove their identity to Traefik.
- The agent's built-in browser runs without Chrome's sandbox, because a container does not grant the user namespaces that the sandbox needs. A page that exploits the browser gets what the agent already has: code execution as `agent`.
- SQLite has no roles. Whoever can write the file controls it, so the release can change the production schema. Migrations are the supported way to change it, but nothing enforces that against code that the agent wrote.
- Backups are on the same volume as the databases. If you lose the volume, you lose both, unless you copy `/data/backups` elsewhere.

## What this design does not promise

The agent can act as an admin who uses it. This version accepts that risk. The agent has three ways to do it:

- The admin's session cookie reaches the app's server and the agent's interface. It also reaches the preview's dev server when `COOKIE_DOMAIN` is set. The agent writes or runs all three, so it can copy the cookie. The session in a copied cookie gives the agent the admin's access, also from inside the container.
- The admin's password passes through the app's sign-in pages, which the agent writes. [ADR-0002](decisions/0002-give-the-website-its-own-sign-in-pages-over-the-auth-api.md) explains why the app has its own sign-in pages.
- The agent's code runs in the admin's browser on the app host. There, the auth server accepts user administration with the admin's session. On the preview host, it accepts only the accounts of the preview.

As an admin, the agent can use the panel: change the deploy mode, approve its own release, change the app's variables and restore a backup. It can also manage users. So the panel and `approve` mode protect against an agent that makes mistakes. They do not protect against an agent that acts against the admin, for example because it follows instructions hidden in a web page.

The appliance is not a strong sandbox. An agent that exploits a privilege-escalation vulnerability could reach the stable plane. For that level of isolation, the agent and the app must run in separate containers. That works only on hosts with Docker and is not part of this version.
