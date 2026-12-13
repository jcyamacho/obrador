# Security

The agent's interface is remote code execution by design: whoever gets in can change the app and publish it. Obrador limits that with three barriers.

1. Only admins reach the agent.
2. The agent cannot reach the stable plane (proxy, auth server, deployer) or the production data.
3. Everything the agent publishes goes through the deployer.

## Threats and mitigations

| Threat | Mitigation | What remains |
| --- | --- | --- |
| A stranger reaches the agent | Traefik `forwardAuth` requires role `admin`, and T3 Code has its own device pairing | A compromised admin account controls the app |
| The agent changes the proxy, the auth server or the deployer | Separate Unix users; their code and configuration belong to `root` or `obrador`; the `obrador` CLI is the only way in | They share a kernel and a container: a local privilege escalation breaks the barrier |
| The agent reads production secrets or data | Separate environment files and database files owned by other Unix users; the agent can only open the development database | The code it writes does run in production with access to that data |
| A malicious or induced change reaches production | `approve` mode: an admin reviews the diff before it is published | In `auto` mode there is no human review |
| The agent follows instructions hidden in a web page or a package | The same barriers; the damage is limited to the workspace and what it publishes | There is no outbound network filter |
| A migration destroys data | Automatic backup before migrating, the backward-compatibility rule, restore from the panel | A restore loses the data written after the backup |
| A broken release takes the site down | Health check before the traffic switch; the previous release stays up; rollback | Errors that the health check does not detect |
| A broken app locks the admin out | The auth server and the agent do not depend on the app; the maintenance page links to the agent | None known |
| A normal user becomes admin | Roles live in the auth database, out of reach of the app and the agent | An admin can promote anyone |

## How the barriers are built

**Unix users.** Traefik, the auth server and the deployer run as `obrador`. The agent, its builds and the live preview run as `agent`. Releases run as `app`. Only `obrador` can use `sudo`, and only to run commands as `app` or `agent`.

**Agent code never runs as the deployer.** Install, quality gate and build run as `agent` with the development environment. The release, the production variable check and the migrations run as `app`. Migration SQL is written by the agent, and SQLite's `ATTACH` would let it open any file its process can read, so it runs as a user that reaches only the production database. The deployer itself only copies files and runs its own fixed statements (pending check, backup, integrity check).

**The build directory is untrusted input.** Packaging does not follow symbolic links, and a release with a symbolic link under `drizzle/` is rejected, so a build cannot make the deployer read a secret file.

**Secrets stay out of process arguments.** Any user in the container can read `/proc/<pid>/cmdline`. The token for `git push` travels in environment variables, and each service is started with only the variables it needs. The agent's process does not inherit the admin password, the auth secret or the git token.

**Database files.** Each database is a SQLite file in its own directory. The auth database belongs to `obrador`, the production database to `app` (with `obrador` in its group), and the development database to `agent`. The agent cannot open the first two. Migrations reach production only through a deploy.

**Network.** Every internal server listens on `127.0.0.1`. Only Traefik listens on the public interface. `/_auth/verify` is reachable only from inside the container.

**Deployer socket.** `/run/obrador/deployer.sock` accepts connections from `obrador` and `agent` only, exposes only the commands of the `obrador` CLI, and logs each call. It never returns production values.

**Panel.** Reached only through Traefik behind the admin check. Every process in the container can reach the panel's loopback port, so the panel does not trust `Host` or `Origin` alone: Traefik adds a header with a random token that only it and the deployer know, and the panel refuses any request without it. State-changing requests must be `POST` with an `Origin` that matches `AGENT_HOST`. The panel shows a permanent warning while the deploy mode is `auto` and when `AGENT_GATE` is `pairing`. Only the panel can change the deploy mode; the agent's CLI cannot.

**Agent and preview hosts** send `X-Robots-Tag: noindex`.

**First admin.** The initial password from `ADMIN_PASSWORD` must be changed at the first sign-in; until then the agent host redirects to the change-password page.

## Choices that weaken the defaults

| Setting | Effect |
| --- | --- |
| Deploy mode `auto` (default) | Nothing stops the agent from publishing. Its guide tells it to publish only when the admin asks, but that is an instruction, not a barrier. Switch to `approve` in the panel when the app has real users. |
| `AGENT_GATE=pairing` | Removes the admin sign-in in front of T3 Code so its native apps can connect. Only T3 Code's pairing protects the agent. |
| `TLS_MODE=off` (default) | Traefik trusts the `X-Forwarded-*` headers it receives, because a platform proxy is expected in front. Do not expose port 8080 directly to the internet in this mode. |

## Known limits

- The auth server rate-limits sign-in attempts per client address. Behind a platform proxy that forwards a chain of addresses, clients can end up sharing one bucket.
- The sign-up switch covers email sign-up and first social sign-in. Users that an admin creates are not affected.
- There is no outbound network filter for the agent.
- Uploaded images are handled by the media service, not by the app. It decides the type from the file's bytes, accepts only raster images, re-encodes every upload (dropping metadata such as location), and serves files with `nosniff` and a sandboxing content security policy, so an upload cannot run script on the website's origin. Image files are not in the backups; only the media index is.
- All Unix users share the container's loopback interface, and nothing stops `agent` from listening on a port. If the auth server or the deployer is down, the agent could take its port (4100 or 4200) and answer in its place; it could also take a release port (5000 to 5099) and receive the app's traffic. The services are not authenticated to Traefik.
- The agent's built-in browser runs without Chrome's sandbox, because a container does not grant the user namespaces it needs. A page that exploits the browser gets what the agent already has: code execution as `agent`.
- SQLite has no roles: the release can change the production schema, because whoever can write the file controls it. Migrations are the supported way to change it, but nothing enforces that against code the agent wrote.
- Backups are on the same volume as the databases. Losing the volume loses both unless you copy `/data/backups` elsewhere.

## What this design does not promise

The appliance is not a strong sandbox. An agent with a privilege-escalation vulnerability could reach the stable plane. If you need that level of isolation, the agent and the app must run in separate containers, which only works on hosts with Docker and is not part of this version.
