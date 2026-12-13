# Obrador

A self-hosted web app that an AI coding agent changes, validates and publishes for you. You deploy it once and get a working web app, a sign-in, and a chat with the agent. No CI, no terminal and no other infrastructure.

The agent is part of the infrastructure, but it cannot touch the pieces that let you recover from its mistakes: the proxy, the auth server, the deployer and the production data.

## What is inside

| Component | Choice | Role |
| --- | --- | --- |
| Proxy | Traefik (file provider) | Single entry point; routes to the healthy release and protects the agent |
| Auth server | Better Auth as its own service | Users and roles of the app; decides who reaches the agent |
| Agent | T3 Code, headless | Web chat on top of Claude Code |
| Deployer | Own service and the `obrador` CLI | Build, migrations, start, health check, traffic switch, rollback |
| App | TanStack Start, Tailwind v4, shadcn/ui | The web app the agent changes |
| Data | SQLite and Drizzle | Separate database files for production, development and auth |
| Runtime and tools | Bun, with Biome for linting | Runs the services and the app; installs, type checks, formats and tests |

An installation is one `appliance` container with one volume at `/data`. There is no database server: the databases are SQLite files on that volume.

## Quick start with Docker Compose

1. Create `.env` next to `compose.yml`:

   ```sh
   ADMIN_EMAIL=you@example.com
   ADMIN_PASSWORD=choose-an-initial-password
   ANTHROPIC_API_KEY=sk-ant-...
   ```

2. Start it:

   ```sh
   docker compose up --build
   ```

3. Open the three hosts. Browsers resolve `*.localhost` to `127.0.0.1` without DNS changes.

   | Host | What you see |
   | --- | --- |
   | `http://app.localhost` | The app |
   | `http://agent.localhost` | The agent, after you sign in as admin |
   | `http://agent.localhost/_obrador/` | The panel: releases, logs, variables, backups |
   | `http://preview.localhost` | Live preview of the agent's uncommitted work |

4. Open `http://agent.localhost/` and sign in with the admin email and password. After you change the initial password you land on the panel, whose "Getting started" guide walks you through the rest of the first setup.
5. Following the guide, link this browser to T3 Code and choose the deploy mode. The app's code is already registered in T3 Code as a project, at `/data/workspace`. Then ask the agent for a change. It finishes each task with `bun run check` and a commit, and you review the result on the preview host. When you are happy with it, tell the agent to publish, and it runs `obrador deploy`.

For Railway, see [railway/README.md](railway/README.md).

## Configuration

A minimal installation needs four values: two hosts, and the email and password of the first admin. Everything else has a default or is generated at the first start.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `APP_HOST` | Yes | | Public host of the app |
| `AGENT_HOST` | Yes | | Host of the agent and the panel |
| `PREVIEW_HOST` | No | No preview | Host of the live preview |
| `ADMIN_EMAIL` | Yes | | First admin user |
| `ADMIN_PASSWORD` | Yes | | Initial password, changed at the first sign-in |
| `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` | No | Sign in from the agent's interface | Model credential |
| `AUTH_SECRET` | No | Generated and stored | Signs sessions |
| `COOKIE_DOMAIN` | No | One cookie per host | Parent domain for a single sign-in across hosts |
| `DEPLOY_MODE` | No | `auto` | Deploy mode of a new installation: `auto` publishes at once; `approve` waits for an admin to approve the diff. An admin changes it later in the panel, and the panel's choice then wins over this variable. |
| `AGENT_GATE` | No | `session` | `session` requires an admin sign-in; `pairing` leaves only T3 Code's device pairing |
| `RELEASES_KEEP` | No | `5` | Releases kept on disk |
| `DEPLOY_HEALTH_TIMEOUT` | No | `60` | Seconds to wait for a new release to become healthy |
| `TLS_MODE` | No | `off` | `off` when TLS ends before the appliance; `acme` makes Traefik request certificates |
| `ACME_EMAIL` | With `acme` | | Certificate account |
| `SMTP_URL`, `MAIL_FROM` | No | No email | Email verification and password recovery |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | No | Off | Sign in with GitHub |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | Off | Sign in with Google |
| `GIT_REMOTE_URL`, `GIT_REMOTE_TOKEN` | No | No remote | Pushes every published release to a remote repository |
| `PORT` | No | `8080` | Port Traefik listens on |

With `compose.yml`, the hosts default to `app.localhost`, `agent.localhost` and `preview.localhost`, and `HTTP_PORT` (default `80`) sets the published port.

Without Compose, the same installation is one command:

```sh
docker run -d -p 80:8080 -v obrador-data:/data \
  -e APP_HOST=app.localhost -e AGENT_HOST=agent.localhost -e PREVIEW_HOST=preview.localhost \
  -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD=choose-an-initial-password \
  -e ANTHROPIC_API_KEY=sk-ant-... \
  ghcr.io/jcyamacho/obrador:latest
```

The keys the app itself needs, such as third-party API keys, are not appliance variables. Manage them in the panel, with one value for production and one for development.

## Repository layout

```text
appliance/          image: Dockerfile, s6 services, Traefik static config, init scripts
services/auth/      auth server (Better Auth)
services/deployer/  deployer, `obrador` CLI and admin panel
template/           seed app, copied to /data/workspace on a new installation
railway/            Railway template notes and config
docs/               architecture, security, deployer contract, operations
```

## Working on Obrador

Each part is an independent package. Bun 1.4.5 is the only tool required: it runs the code, installs dependencies, type checks, formats and tests. Biome does the linting.

```sh
cd services/auth && bun install && bun run check
cd services/deployer && bun install && bun run check
cd template && bun install && bun run check && bun run build
```

`docker compose -f compose.yml -f compose.dev.yml up --build` mounts the service sources over the image, so a container restart picks up a change.

## Documentation

- [Architecture](docs/architecture.md)
- [Security](docs/security.md)
- [Deployer contract](docs/deployer-contract.md)
- [Operations](docs/operations.md)
