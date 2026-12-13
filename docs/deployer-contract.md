# Deployer contract

The deployer turns a commit of `main` into a running release. It knows nothing about the app beyond the contract on this page. An app that keeps the contract can be published; one that breaks it fails the deploy before production changes.

## What the app must provide

| Requirement | Value |
| --- | --- |
| Runtime and package manager | Bun, with a committed `bun.lock` (the deploy installs with `bun install --frozen-lockfile`) |
| Script `build` | Production build that writes `.output/` |
| Script `start` | `bun .output/server/index.mjs` |
| Script `check` | Type check, lint and tests; a non-zero exit stops the deploy |
| Script `dev` | Dev server that accepts `--host` and `--port` |
| Script `db:generate` | `drizzle-kit generate`, writes SQL to `drizzle/` |
| Script `db:migrate` | Applies `drizzle/` to `DATABASE_URL` (used for the development database) |
| Script `db:seed` | Loads example data into the development database |
| Port | The one in `PORT`, on the address in `HOST` |
| Health check | `GET /healthz` returns 200 only when the server and the database respond |
| Migrations | SQLite SQL files in `drizzle/` with `drizzle/meta/_journal.json`, as written by `drizzle-kit generate` |
| Variables | Declared and validated in `src/env.ts` |

`src/env.ts` must load on its own (`bun --no-env-file -e "await import('./src/env.ts')"`): no path aliases, and no imports besides `zod`. The scripts run with `bun run`, and the image has no Node.js: `node` there is a link to `bun`. The deployer loads it with the production environment before the build, so a missing production variable stops the deploy with a message that names it.

## What the deployer provides

These variables are set for the release (production values) and for the preview and build steps (development values). Their names are reserved; the panel rejects them as app variables.

| Variable | Production | Development |
| --- | --- | --- |
| `DATABASE_URL` | `file:/data/db/prod/app.db` | `file:/data/db/dev/app.db` |
| `NODE_ENV` | `production` | `development` (`production` for the build step) |
| `PORT` | The release's port, 5000 to 5099 | Not set; the preview is started with `--port 5173` |
| `HOST`, `NITRO_HOST` | `127.0.0.1` | Not set |
| `AUTH_INTERNAL_URL` | `http://127.0.0.1:4100` | Same |
| `APP_HOST`, `AGENT_HOST` | The configured hosts | Same |
| `PREVIEW_HOST` | The preview host, only when the installation has one | Same |

App variables that an admin defines in the panel are added to these. The rendered files are `/data/env/app.prod.env` and `/data/env/app.dev.env`; the workspace's `.env` is a link to the development file.

The database is SQLite, opened with `bun:sqlite` through Drizzle's bun-sqlite driver. The deployer creates the production file, and the migrations are applied as user `app` before the release starts. Every connection must set `journal_mode = WAL`, `busy_timeout` and `foreign_keys = ON`: two releases share the file for a few seconds during a traffic switch.

## Releases

A release id is the full commit SHA, or `seed` for the release built into the image. A release is a self-contained directory:

```text
/data/releases/<id>/
├── .output/        the Nitro build, with its dependencies bundled
├── drizzle/        the migrations of that commit
└── release.json    id and creation time
```

`/data/current` links to the active release. `/data/state/releases.json` records each release with its date, port, state and applied migrations.

Packaging accepts only `.output` and `drizzle` from the build, stores symbolic links as written without following them, and rejects any link under `drizzle/`.

## Migrations

- Migrations run before the new code starts, and a rollback does not undo them. Each migration must leave the previous release working: add first, remove in a later deploy.
- "Pending" follows Drizzle's rule: journal entries newer than the newest row in the migrations table.
- When something is pending, the deployer first copies the production database to `/data/backups/pre-<id>.db.gz`.
- SQLite's `ALTER TABLE` is limited, and Drizzle rebuilds a table for the changes it cannot express. A rebuild is still one migration and must still leave the previous release working.
- Migrations run with foreign keys switched off on their connection. With them on, a table rebuild drops the old table inside a transaction and its `ON DELETE CASCADE` deletes the child rows. The deployer checks `PRAGMA foreign_key_check` afterwards and warns about violations. The app's `db:migrate` must do the same for the development database.

## The `obrador` CLI

The agent's only way to act on the infrastructure. It talks to the deployer over `/run/obrador/deployer.sock`, which exposes these commands and nothing else.

| Command | Effect |
| --- | --- |
| `obrador deploy` | Publishes the current commit of `main`. Requires a clean working tree. Streams each step. |
| `obrador status [--json]` | Active release, last deploy, pending approvals, preview state |
| `obrador logs [--release <id>] [--deploy] [--preview] [--tail <n>]` | Output of the active release by default; `--deploy` for the build log of the last deploy; `--preview` for the dev server |
| `obrador rollback [<id>]` | Points traffic at the previous release, or the given one. Does not change data. |
| `obrador preview restart` | Restarts the preview server |
| `obrador db reset-dev` | Deletes the development database, applies the migrations and runs the seed |
| `obrador env list` | Names of the app variables; values only for development |

The CLI exits non-zero on failure and prints what to do next. In `approve` mode, `obrador deploy` records a request and returns; the pipeline runs when an admin approves it in the panel.

There is no CLI command to restore a database, read production values or start and stop releases.

## Failure behavior

| Failure in | State afterwards |
| --- | --- |
| Snapshot, install, variable check, quality gate, build, package | Production untouched; the deploy log has the output |
| Migration | The schema may have changed; the previous release keeps serving |
| Start or health check | The new process is stopped; the previous release keeps serving |
| After the traffic switch | The new release serves; `obrador rollback` goes back |

Only one deploy, rollback or restore runs at a time. A second request fails at once with a message that says what is running.
