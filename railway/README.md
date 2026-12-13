# Obrador on Railway

An installation is one service: the appliance, with one volume. The databases are SQLite files on that volume, so there is no database service to add.

| Service | Source | Volume | Public domain |
| --- | --- | --- | --- |
| `appliance` | The published image, or this repository with `railway.json` | One volume mounted at `/data` | Yes, to port 8080 |

## Setting up the template

1. Create a project and add a service for the appliance. Either deploy the published image (`ghcr.io/jcyamacho/obrador:latest`), or deploy this repository and set the service's config file path to `railway/railway.json`, which selects `appliance/Dockerfile` and the `/ping` health check.
2. Attach a volume to the appliance and mount it at `/data`.
3. Set the appliance variables:

   | Variable | Value |
   | --- | --- |
   | `PORT` | `8080` |
   | `APP_HOST` | The app's domain, without scheme |
   | `AGENT_HOST` | The agent's domain, without scheme |
   | `PREVIEW_HOST` | Optional third domain for the live preview |
   | `ADMIN_EMAIL` | Email of the first admin |
   | `ADMIN_PASSWORD` | Initial password, for example `${{secret(24)}}` in a template |
   | `ANTHROPIC_API_KEY` | Model credential for the agent |
   | `COOKIE_DOMAIN` | The parent domain, when all hosts share one |

4. Add the domains to the appliance, all pointing to port 8080.

`railway.json` covers the build and the health check only. Railway's config file has no fields for volumes, ports or domains, so steps 2 to 4 are part of the template definition in the Railway dashboard. Railway's documentation marks this config file format as deprecated in favor of its newer infrastructure-as-code format; check the current documentation before relying on it.

## Domains

Obrador needs two host names on the same service (three with the preview), because the agent's interface and the Vite dev server each expect the root of their own origin.

With your own domain, point a wildcard (`*.example.com`) at the appliance and set `APP_HOST=app.example.com`, `AGENT_HOST=agent.example.com`, `PREVIEW_HOST=preview.example.com` and `COOKIE_DOMAIN=example.com`. One sign-in then covers every host.

Without your own domain, the service needs one Railway-generated domain per host. If Railway gives the service a single generated domain, add one small proxy service per extra host: any reverse proxy image that listens on `$PORT`, forwards to `appliance.railway.internal:8080` and keeps the original `Host` header. Each proxy service gets its own generated domain, and that domain is the value of `AGENT_HOST` or `PREVIEW_HOST`. Without a shared parent domain, the admin signs in once on each host.

## What Railway constrains

- There is no Docker socket and no privileged mode, so the app runs as a process inside the appliance and not in a container of its own.
- A service has one volume, which is all Obrador needs: code, releases, databases and backups live under `/data`.
- A service with a volume has a short outage on every Railway redeploy. Publishing from the agent is not a Railway redeploy and has no outage; updating the appliance image is.
- TLS ends at Railway. Keep `TLS_MODE=off`.
- The deployer switches Unix users with `sudo`, which needs a container runtime that allows setuid binaries.
- The volume must be a local disk, not a network file system: SQLite's locking is not reliable over NFS.

## Backups

Database backups are written to the same volume as the databases. Use the platform's volume backups if it offers them, or copy `/data/backups` elsewhere, to survive the loss of the volume.

## Resources

The appliance runs the agent, a Vite build, the live preview and the release at the same time. Start with at least 2 GB of memory and watch the usage during a deploy; the real minimum has not been measured.
