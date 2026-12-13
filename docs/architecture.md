# Architecture

Obrador is deployed once. From then on a coding agent with a web interface changes the app, validates it and publishes it without leaving that environment.

One rule shapes the design: the agent is part of the infrastructure, but it cannot touch the pieces that let you recover from its mistakes (the proxy, the auth server, the deployer and the production data).

## Services

An installation is one service: an `appliance` container with a volume at `/data`. The databases are SQLite files on that volume, so there is no database server. The app runs as a process inside the appliance, not in a container of its own, because platforms such as Railway do not let a container start other containers.

Inside the appliance there are two planes.

| Plane | Processes | The agent can write to it |
| --- | --- | --- |
| Stable | Traefik, auth server, media service, deployer | No |
| Mutable | T3 Code (the agent), live preview, app releases | Only the workspace and its own home |

## Processes

s6-overlay starts and supervises the fixed processes. The deployer starts and stops the app's processes.

| Process | Unix user | Listens on | Writes to |
| --- | --- | --- | --- |
| Traefik | `obrador` | `0.0.0.0:8080`, the only public port | Nothing |
| Auth server | `obrador` | `127.0.0.1:4100` | The auth database |
| Media service | `obrador` | `127.0.0.1:4400` | `/data/media` |
| Deployer | `obrador` | `127.0.0.1:4200` and `/run/obrador/deployer.sock` | `/data/releases`, `/data/state`, the Traefik dynamic config |
| T3 Code | `agent` | `127.0.0.1:4300` | `/data/workspace`, `/data/agent` |
| Live preview (`vite dev`) | `agent` | `127.0.0.1:5173` | `/data/workspace`, the development database |
| Active release | `app` | `127.0.0.1:5000-5099`, one port per release | The production database |

Before any service starts, an init step running as root creates the directories with their ownership, generates the secrets and the environment files, and creates the workspace from the seed app on a new installation.

## Routing

All traffic enters through Traefik, which routes by host name. Hosts are used instead of path prefixes because T3 Code and the Vite dev server each expect the root of their origin.

| Host | Path | Goes to | Who gets in |
| --- | --- | --- | --- |
| `APP_HOST` | `/` | Active release | Public; the app decides per route |
| `AGENT_HOST` | `/` | T3 Code | Role `admin` |
| `AGENT_HOST` | `/_obrador/*` | Deployer panel | Role `admin` |
| `PREVIEW_HOST` | `/` | Live preview | Role `admin` |
| Any host | `/_auth/*` | Auth server | Public (sign-in, sign-up, session) |

- The static Traefik configuration ships in the image. The dynamic configuration is one file, `/run/obrador/traefik/dynamic.yml`, which only the deployer writes, atomically, on every release change.
- The agent and preview hosts are protected by a `forwardAuth` middleware that asks the auth server before each request, including WebSocket upgrades.
- The app service is a failover pair: Traefik health-checks the active release on `/healthz` and serves a static maintenance page, with a link to the agent, whenever no release is healthy.
- `/_auth/verify`, the endpoint behind `forwardAuth`, is blocked for requests that come from outside the container.

## Authentication

The auth server is a separate service built on Better Auth. It serves the app and the agent at once. It does not live inside the app because, if the agent broke the app, the admin would lose the sign-in and could not reach the agent to fix it.

- Users, sessions and accounts live in the auth database, which only the auth server can reach.
- There are two roles, `admin` and `user`. The first admin is created at startup from `ADMIN_EMAIL` and `ADMIN_PASSWORD` and must change the password at the first sign-in.
- The app never installs Better Auth on its server. Its forms call `/_auth/api/*` on their own origin, and its server asks the auth server over `127.0.0.1` who the current user is.
- The app keeps a `profiles` table (auth user id, name, email) that it updates from the session, so app tables can reference users without reading the `auth` database.
- With hosts under one parent domain and `COOKIE_DOMAIN` set, one sign-in covers every host. Otherwise the admin signs in once per host; the users are the same.
- T3 Code keeps its own access control by device pairing. The panel's "Link this browser" button creates a one-time pairing link, so the admin never needs a terminal.

## Publishing a release

The agent works in `/data/workspace`, a git repository whose `main` branch is the source of truth. It interacts with the infrastructure only through the `obrador` CLI, which talks to the deployer over a Unix socket.

The agent's guide tells it to finish each task with a commit and to publish only when the admin asks, so the admin reviews the change in the live preview first.

`obrador deploy` runs these steps for the current commit of `main`:

1. Lock. One deploy at a time.
2. Snapshot. Requires a clean tree and exports the commit to `/data/builds/<sha>`.
3. Install, with the frozen lockfile.
4. Production variable check. The app's `src/env.ts` is loaded with the production environment; a missing variable stops the deploy here.
5. Quality gate: `bun run check` (types, lint, format, tests).
6. Build: `bun run build`.
7. Package. Copies `.output`, the migrations and a `release.json` to `/data/releases/<sha>`.
8. Backup. If migrations are pending, copies the production database first.
9. Migrate the production database, as user `app`.
10. Start the release on a free port as user `app`.
11. Health check on `/healthz`, up to `DEPLOY_HEALTH_TIMEOUT` seconds.
12. Switch traffic by rewriting the Traefik config, then stop the previous release after a grace period and prune old releases.

Steps 2 to 6 run as user `agent`, so code the agent wrote never runs as the deployer.

| Failure in | Result | What happens next |
| --- | --- | --- |
| Steps 2 to 7 | Production is untouched | The agent reads `obrador logs` and fixes the commit |
| Step 9 | The schema may have changed, the code has not | Backward-compatible migrations keep the previous release working; restore from the backup if needed |
| Steps 10 and 11 | The new release does not start or answer | It is stopped; the previous release keeps serving |
| After step 12 | The new release serves but misbehaves | `obrador rollback` points traffic at the previous release |

A rollback changes code, not data. Restoring the database is an explicit admin action in the panel.

On a new installation the deployer starts a seed release that was built into the image, so the app answers without waiting for a first build.

## Data

There are three SQLite databases, one file each, in separate directories. File ownership decides who reaches which, so the agent can only open the development one.

| Database | File | Who can open it |
| --- | --- | --- |
| Auth | `/data/db/auth/auth.db` | `obrador`: the auth server, and the deployer for backups |
| Production | `/data/db/prod/app.db` | `app` and `obrador`: the active release, and the deployer for migrations, backups and restore |
| Development | `/data/db/dev/app.db` | `agent`: the agent and the live preview |

Every connection uses write-ahead logging and a busy timeout, because the old and the new release overlap for a few seconds during a traffic switch and the deployer migrates while a release serves. SQLite allows one writer at a time.

The volume must be a local disk. SQLite's locking is not reliable on a network file system.

## The `/data` volume

```text
/data
├── workspace/            git repository of the app; the agent writes here
├── agent/                home of the agent: T3 Code state and logins
├── builds/<sha>/         temporary build directories
├── releases/<id>/        .output, drizzle/ and release.json
├── current -> releases/<id>
├── state/                release records, app variables, deploy lock
├── db/                   SQLite databases: auth, prod, dev
├── media/                uploaded images: prod, dev
├── secrets/              the generated auth secret
├── env/                  rendered environment files for production and development
├── backups/              pre-migration and daily database copies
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
| `state`, `backups`, `secrets`, `env/app.prod.env` | `obrador` | Nothing |
| `logs` | `obrador` | Read only through `obrador logs` |
