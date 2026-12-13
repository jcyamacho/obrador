# Obrador on Railway

An installation is one service, the appliance, with one volume. The databases are SQLite files on that volume, so you do not add a database service.

| Service | Source | Volume | Public domain |
| --- | --- | --- | --- |
| `appliance` | The published image, or this repository with `railway.json` | One volume mounted at `/data` | Yes, to port 8080 |

## Setting up the template

1. Create a project and add a service for the appliance. You can deploy the published image (`ghcr.io/jcyamacho/obrador:latest`). You can also deploy this repository and set the service's config file path to `railway/railway.json`, which selects `appliance/Dockerfile` and the `/ping` health check.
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

`railway.json` covers only the build and the health check. Railway's config file has no fields for volumes, ports or domains, so steps 2 to 4 are part of the template definition in the Railway dashboard. Railway's documentation marks this config file format as deprecated and recommends its newer infrastructure-as-code format. Check the current documentation before you rely on it.

## Domains

Obrador needs two host names on the same service, or three with the preview. The agent's interface and the Vite dev server each expect to be at the root of their own origin, so they cannot share a host name.

With your own domain, point a wildcard (`*.example.com`) at the appliance and set `APP_HOST=app.example.com`, `AGENT_HOST=agent.example.com`, `PREVIEW_HOST=preview.example.com` and `COOKIE_DOMAIN=example.com`. One sign-in then covers every host.

Without your own domain, the service needs one Railway-generated domain per host. If Railway gives the service only one generated domain, add one small proxy service for each extra host. Any reverse proxy image works if it listens on `$PORT`, forwards to `appliance.railway.internal:8080` and keeps the original `Host` header. Each proxy service gets its own generated domain, and that domain is the value of `AGENT_HOST` or `PREVIEW_HOST`. Without a shared parent domain, the admin signs in once on each host.

## What Railway constrains

- Railway has no Docker socket and no privileged mode, so the app runs as a process inside the appliance, not in a container of its own.
- A service has one volume, which is all Obrador needs: code, releases, databases, images and backups are all under `/data`.
- A service with a volume is unavailable for a short time on every Railway redeploy. Publishing from the agent is not a Railway redeploy, so it causes no outage. Updating the appliance image is a redeploy, so it does.
- Railway ends TLS before requests reach the appliance. Keep `TLS_MODE=off`.
- The deployer switches Unix users with `sudo`, which needs a container runtime that allows setuid binaries.
- The volume must be a local disk, not a network file system, because SQLite's locking is not reliable over NFS.

## Backups

Database backups are written to the same volume as the databases, and the uploaded image files are not backed up. To survive the loss of the volume, use the platform's volume backups if it offers them, or copy `/data/backups` and `/data/media/prod` elsewhere.

## Resources

The appliance runs the agent, a Vite build, the live preview and the release at the same time. Start with at least 2 GB of memory and watch the memory use during a deploy. The real minimum has not been measured.
