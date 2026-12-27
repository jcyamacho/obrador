# Architecture

You deploy Obrador once. After that, a coding agent with a web interface changes the app, checks it and publishes it, all inside the same installation.

One rule shapes the design: the agent is part of the infrastructure, but it cannot change the pieces that let you recover from its mistakes. Those pieces are the proxy, the auth server, the deployer and the production data.

## Services

An installation is one service: an `appliance` container with a volume at `/data`. The databases are SQLite files on that volume, so there is no database server. The app runs as a process inside the appliance, not in its own container, because platforms such as Railway do not let a container start other containers.

Some platforms give each container only one address, and an installation needs up to three. There, each other host has a door: an extra container that runs only Caddy, with the configuration in `railway/Caddyfile`. A door sends every request to the appliance over the private network of the platform and keeps the `Host` and `X-Forwarded-*` headers. A door has no volume, no secrets and no checks of its own: the appliance makes every decision. [Obrador on Railway](railway.md) uses two doors, and the reasons are in [ADR-0009](decisions/0009-give-each-host-an-address-with-a-door-on-platforms-with-one-address-per-container.md).

The processes inside the appliance belong to two planes.

| Plane | Processes | The agent can write to it |
| --- | --- | --- |
| Stable | Traefik, auth server, media service, deployer | No |
| Mutable | T3 Code (the agent), live preview, app releases | Only the workspace, the build directories, the development database and its own home |

## Processes

s6-overlay starts and supervises the fixed processes. The deployer starts and stops the live preview and the app releases. An admin can also stop the agent from the panel.

The image starts s6 with its own script, `appliance/scripts/start.sh`, because the `/init` of s6-overlay works only as process 1. Some platforms, such as Railway, start every container under an init of their own. If the init step or a service cannot start, the container stops with an error, so that the platform can restart it.

| Process | Unix user | Listens on | Writes to |
| --- | --- | --- | --- |
| Traefik | `obrador` | `0.0.0.0:8080` (or the port in `PORT`), plus `0.0.0.0:8443` when `TLS_MODE=acme`. These are the only public ports. | `/data/acme`, when `TLS_MODE=acme` |
| Auth server | `obrador` | `127.0.0.1:4100` and, when `PREVIEW_HOST` is set, `/run/obrador/auth/auth.sock` | The auth database and the preview's accounts |
| Media service | `obrador` | `127.0.0.1:4400` | `/data/media` |
| Deployer | `obrador` | `127.0.0.1:4200`, `/run/obrador/deployer.sock` and, as the gate of the live preview, `127.0.0.1:5173` | `/data/releases`, `/data/current`, `/data/state`, `/data/env`, `/data/backups`, `/data/logs`, the production database (to restore a backup), the Traefik dynamic configuration |
| T3 Code | `agent` | `127.0.0.1:4300` | `/data/workspace`, `/data/agent` |
| Live preview (`vite dev`), only when `PREVIEW_HOST` is set and while someone uses it | `agent` | `127.0.0.1:5174`, behind the deployer on port 5173 | `/data/workspace`, the development database |
| Active release | `app` | One port per release, from `127.0.0.1:5000` to `127.0.0.1:5099` | The production database |

The live preview runs only while it is used. The deployer listens on the preview port. A connection to that port starts the dev server, and the deployer then relays the connection to it without reading its bytes. When no connection has been open for `PREVIEW_IDLE_MINUTES` (15 by default), the deployer stops the dev server. With `PREVIEW_IDLE_MINUTES=0` there is no gate: the dev server listens on port 5173 itself and runs all the time. The reasons are in [ADR-0001](decisions/0001-start-the-live-preview-on-demand-behind-a-deployer-gate.md).

An admin can stop the agent to free its memory. The deployer then creates the file `/data/state/agent-stopped` and ends every process of user `agent`. The T3 Code service of s6-overlay waits while that file exists, so T3 Code does not start again, also after the container restarts. Meanwhile, Traefik sends the agent host to the deployer, which answers with a page that links to the panel. When the admin starts the agent, the deployer removes the file and T3 Code starts.

An admin can also take the website offline from the panel. The deployer then creates the file `/data/state/website-offline` and writes the Traefik configuration without the routes to the active release and to the website's images. The deployer answers every request for the website with a page that says that the site is closed. The active release keeps running, so a deploy, a rollback and a restore work as usual, and the website stays offline after them and after the container restarts. The reasons are in [ADR-0008](decisions/0008-take-the-website-offline-in-the-proxy.md).

T3 Code works through a provider, such as Claude Code or Codex. The image contains no provider: they live in the agent's home, which is on the volume, because T3 Code can update Claude Code only there. When the appliance has a Claude credential and Claude Code is missing, the T3 Code service runs Anthropic's installer as `agent` before it starts T3 Code. Without that credential, the admin chooses a provider and installs it from T3 Code.

Before any service starts, an init script runs as root on every container start. It checks the required variables and creates the directories with their owners. It then runs the deployer's init step as `obrador`, which generates the auth secret and writes the environment files. On a new installation, it also creates the workspace from the seed app as `agent`. If that was interrupted, the next start does it again. A workspace that already has files is never written over, even when its `.git` folder is missing. The first commit of the workspace is that seed app without changes. The image keeps its template in `/opt/obrador/template`, which the agent can read, so the agent can later find what is new in the template and add it to the website. The file `/opt/obrador/revision` names the commit of this repository that the image was built from. It is empty in an image that was built locally.

## Routing

All traffic enters through Traefik, which routes by host name. Obrador uses separate hosts instead of path prefixes because T3 Code and the Vite dev server each expect to own the root of their origin.

| Host | Path | Goes to | Who gets in |
| --- | --- | --- | --- |
| `APP_HOST` | `/` | Active release, or the deployer while the website is offline | Public. The app decides for each route. |
| `AGENT_HOST` | `/` | T3 Code | Role `admin` |
| `AGENT_HOST` | `/_obrador/*` | Deployer panel | Role `admin` |
| `PREVIEW_HOST`, when set | `/` | Live preview | A browser with an admin's preview pass |
| `PREVIEW_HOST`, when set | `/_media/*`, `/_auth/*` | Media service, auth server | A browser with an admin's preview pass, except on `/_auth/preview/enter`, which gives the pass |
| `APP_HOST` | `/_media/*` | Media service, or the deployer while the website is offline | Public. The media service checks each request itself. |
| Any other host | `/_auth/*` | Auth server | Public (sign-in, sign-up, session) |

- Traefik tries routes in this order of priority: `/_auth/verify` (1000), `/_auth` on the preview host (950 for the address that gives the pass, 940 for the rest), `/_auth` (900), `/_media` on the preview host (860), `/_media` (850), the panel (800), the agent (700), the preview (600) and the app (500). So the auth and media paths answer on the app host before the app sees the request.
- The static Traefik configuration ships in the image. The dynamic configuration is one file, `/run/obrador/traefik/dynamic.yml`. Only the deployer writes it: when it starts, on every release change, and when an admin turns the agent or the website on or off, always by replacing the whole file at once.
- A `forwardAuth` middleware protects the agent host and the panel, and another one protects the preview host. Each asks the auth server before each request, including WebSocket upgrades. With `AGENT_GATE=pairing`, T3 Code on the agent host has no such check, but the panel keeps it.
- The media service serves image files and `GET /_media/api/limits` without a session. Listing, uploading, reading an image's record and deleting need a session, which the media service looks up in the auth server. The app host uses the production image store and the preview host uses the development store.
- Traefik compresses the pages, scripts, styles and data of the app route for browsers that accept it. Other types, such as photos and streams of events, pass through unchanged. An app does not need to compress its own responses.
- Traefik waits up to 5 minutes for the whole of a request, so that a photo can be uploaded over a slow connection.
- The app route has a fallback. Traefik checks `/healthz` on the active release every 5 seconds. When no release is healthy, the deployer answers instead with a maintenance page that links to the panel.
- `/_auth/verify`, the endpoint behind `forwardAuth`, refuses requests that come from outside the container.

## Authentication

The auth server is a separate service built on Better Auth. One auth server handles sign-in for the app, the agent and the media service. It does not live inside the app because, if the agent broke the app, the admin would lose the sign-in and could not reach the agent to fix it.

- Users, sessions and accounts live in the auth database. The app, the media service and Traefik ask the auth server over HTTP. Besides the auth server, only the deployer opens the file, to back it up.
- The preview has its own users, sessions and accounts, in a second database of the auth server. The host of a request decides which of the two databases the auth server uses. At its start, it creates a test user and a test admin in the preview's database. The agent gets them from the `obrador` command and the admin from the panel, through the deployer, which asks the auth server on a Unix socket. If it cannot load that database, it starts without the preview's accounts: the preview host is closed, and the website, the agent and the panel keep working. The reasons are in [ADR-0005](decisions/0005-give-the-preview-accounts-of-its-own.md).
- There are two roles, `admin` and `user`. The auth server creates the first admin at startup from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. That admin must change the password at the first sign-in.
- The app uses only Better Auth's browser client. Its forms call `/_auth/api/*` on their own origin. Its server does not run Better Auth: it asks the auth server over `127.0.0.1` who the current user is.
- The app keeps a `profiles` table with the auth user id, name and email, and updates it from the session. App tables reference `profiles`, so the app never reads the auth database.
- When all hosts are under one parent domain and `COOKIE_DOMAIN` is set, one sign-in covers the app host and the agent host. Otherwise the admin signs in once on each of them, with the same account.
- The preview host separates access from identity. A preview pass opens the host: the auth server gives it to a browser after it finds an admin's session on the agent host, and the pass ends with that session. The website in the preview has its own session cookie, which no other host shares. So an admin arrives there signed out, and can sign in with any account of the preview and sign out without losing access. The reasons are in [ADR-0004](decisions/0004-open-the-preview-with-a-pass-that-is-not-the-website-session.md).
- T3 Code also has its own access control, which pairs each browser with the agent. The panel pairs a browser when an admin opens the agent through `/_obrador/agent`. That route sends the browser's cookies to T3 Code's session endpoint (`/api/auth/session`) to find out whether the browser is paired. If it is, the route redirects to the agent. If it is not, the route creates a one-time pairing link and redirects to that link. For another device, the panel shows a pairing link. The admin never needs a terminal.

## Publishing a release

The agent works in `/data/workspace`, a git repository. Its `main` branch is the source of truth. The agent acts on the infrastructure only through the `obrador` CLI, which talks to the deployer over a Unix socket.

The agent's guide tells it to finish each task with a commit and to publish only when the admin asks. So the admin reviews the change in the live preview first.

`obrador deploy` runs these steps for the current commit of `main`:

1. Lock. Only one deploy, rollback or restore runs at a time. An admin can cancel a running deploy or rollback in the panel.
2. Snapshot. Requires a clean working tree, then exports the commit to `/data/builds/<sha>`.
3. Install the dependencies, with the frozen lockfile.
4. Check the production variables. The app's `src/env.ts` is loaded with the production environment. A missing variable stops the deploy here.
5. Quality gate: `bun run check` (types, lint, format and tests).
6. Build: `bun run build`.
7. Package. Copies `.output` and `drizzle` into `/data/releases/<sha>` and adds a `release.json`.
8. Backup. If migrations are pending, copies the production database first. If the database would skip one of the release's migrations, the deploy stops here.
9. Migrate the production database, as user `app`.
10. Start the release as user `app`, on a free port from 5000 to 5099.
11. Health check: wait for `/healthz` to answer 200, for up to `DEPLOY_HEALTH_TIMEOUT` seconds (60 by default).
12. Switch traffic by rewriting the Traefik configuration and pointing `/data/current` at the new release. Then stop the previous release after a 10-second grace period, delete releases beyond `RELEASES_KEEP` (5 by default), and start the push of the commit to `GIT_REMOTE_URL` when it is set. The deploy does not wait for the push to end.

Steps 2, 3, 5 and 6 run as user `agent`. In step 7, user `agent` also packs the build into an archive, and the deployer only unpacks that archive. Steps 4 and 9 run as user `app`. Code that the agent wrote never runs as the deployer's user.

Every command has a time limit, because a command that never ends would hold the lock and prevent a rollback. The limit is 2 minutes for the check of the production variables and 30 minutes for the other steps. The deployer stops a command that passes its limit, and the step fails.

| Failure in | Result | What happens next |
| --- | --- | --- |
| Steps 2 to 8 | Production is untouched | The agent reads `obrador logs` and fixes the commit |
| Step 9 | The schema may have changed, the code has not | Backward-compatible migrations keep the previous release working. An admin can restore the backup if needed. |
| Steps 10 and 11 | The new release does not start or does not answer | The new release is stopped, and the previous release keeps serving |
| After step 12 | The new release serves but misbehaves | `obrador rollback` points traffic at the previous release |

A rollback changes code, not data. Restoring the database is a separate action that an admin takes in the panel.

On a new installation, the deployer starts a seed release that was built into the image, so the app answers without waiting for a first build.

## Data

There are six SQLite databases, one file each. The auth server's two databases share a directory, and each of the others has its own. File ownership decides which process can open which file, so the agent can only open the development app database.

| Database | File | Who can open it |
| --- | --- | --- |
| Auth | `/data/db/auth/auth.db` | `obrador`: the auth server, and the deployer for backups |
| Accounts of the preview | `/data/db/auth/preview.db` | `obrador`: the auth server. It has no backup, because a reset creates the test accounts again |
| Production | `/data/db/prod/app.db` | `app`: the active release, the migrations, and the processes that the deployer starts to read or copy the database. The deployer itself, as `obrador`, only replaces the file in a restore |
| Development | `/data/db/dev/app.db` | `agent`: the agent and the live preview |
| Media index, website | `/data/media/prod/media.db` | `obrador`: the media service, and the deployer for backups and usage figures |
| Media index, preview | `/data/media/dev/media.db` | `obrador`: the media service |

Every connection uses write-ahead logging and a busy timeout, because SQLite allows only one writer at a time. During a traffic switch, the old and the new release use the production database together for a few seconds. The deployer also migrates while a release serves.

The volume must be a local disk, because SQLite's locking is not reliable on a network file system.

## The `/data` volume

```text
/data
├── workspace/            git repository of the app; the agent writes here
├── agent/                home of the agent: its providers, T3 Code state and logins
├── builds/               temporary build directories, one for each commit, and archives such as the zip of a code download
├── releases/<id>/        .output, drizzle/ and release.json
├── current -> releases/<id>
├── state/                release records, app variables, deploy lock, git mirror
├── db/                   SQLite databases: auth, prod, dev
├── media/                uploaded images and their index: prod, dev
├── secrets/              the generated auth secret
├── env/                  rendered environment files for production and development
├── backups/              pre-migration copies, and the newest 7 daily copies of the production, auth and media index databases, and the data that a restore replaced
├── acme/                 certificates, when TLS_MODE=acme
└── logs/                 deploy, release and preview logs
```

| Directory | Owner | The agent can |
| --- | --- | --- |
| `workspace`, `agent`, `builds` | `agent` | Read and write |
| `env/app.dev.env` | `obrador` | Read |
| `releases` | `obrador` | Read |
| `db/dev` | `agent` | Read and write |
| `db/prod`, `db/auth` | `app`, `obrador` | Nothing |
| `media` | `obrador` | Nothing. Images are reached only through HTTP. |
| `state`, `backups`, `secrets`, `env/app.prod.env` | `obrador` | Nothing |
| `logs` | `obrador` | Read only through `obrador logs` |
