# Deployer contract

The deployer turns a commit of `main` into a running release. It knows nothing about the app beyond the contract on this page. An app that keeps the contract can be published. An app that breaks it fails the deploy before production changes.

## What the app must provide

| Requirement | Value |
| --- | --- |
| Runtime and package manager | Bun, with a committed `bun.lock` (the deploy installs with `bun install --frozen-lockfile`) |
| Script `build` | Production build that writes `.output/` |
| Script `start` | `bun .output/server/index.mjs`. The deployer runs this command directly. |
| Script `check` | Quality gate, such as type check, lint, format check and tests. A non-zero exit stops the deploy. |
| Script `dev` | Dev server that accepts `--host` and `--port`, and answers requests that a proxy forwards for the preview host |
| Script `db:generate` | `drizzle-kit generate`, which writes SQL to `drizzle/` |
| Script `db:migrate` | Applies `drizzle/` to `DATABASE_URL`. Only the development database uses it. |
| Script `db:seed` | Loads example data into the development database |
| Port | The one in `PORT`, on the address in `HOST` |
| Health check | `GET /healthz` returns 200 only when the server and the database respond |
| Migrations | SQLite SQL files in `drizzle/` with `drizzle/meta/_journal.json`, as `drizzle-kit generate` writes them |
| Variables | Declared and validated in `src/env.ts` |

Before the build, the deployer loads `src/env.ts` as user `app` with the production environment. A missing production variable then stops the deploy with a message that names the variable. For this check, `src/env.ts` must load on its own (`bun --no-env-file -e "await import('./src/env.ts')"`), so it can use no path aliases and can import only `zod`.

The scripts run with `bun run`. The image has no Node.js: `node` there is a link to `bun`.

## What the deployer provides

The deployer sets these variables for the release and the production variable check (production values), and for the preview and build steps (development values). Their names are reserved, except `SITE_NAME`, and the panel rejects a reserved name as an app variable.

| Variable | Production | Development |
| --- | --- | --- |
| `DATABASE_URL` | `file:/data/db/prod/app.db` | `file:/data/db/dev/app.db` |
| `NODE_ENV` | `production` | `development` (`production` for the build step) |
| `PORT` | The release's port, from 5000 to 5099 | Not set. The preview starts with `--port`, and the dev server must listen on the port it names: 5174, or 5173 when `PREVIEW_IDLE_MINUTES` is 0. |
| `HOST`, `NITRO_HOST` | `127.0.0.1` | Not set. The preview starts with `--host 127.0.0.1`. |
| `AUTH_INTERNAL_URL` | `http://127.0.0.1:4100` | Same |
| `APP_HOST`, `AGENT_HOST` | The configured hosts | Same |
| `PREVIEW_HOST` | The preview host, only when the installation has one | Same |
| `SITE_NAME` | The name of the installation, only when it has one. An app variable with this name replaces it. | Same |

The app can send an admin to the agent with a link to `//<AGENT_HOST>/_obrador/agent`. The panel answers there, pairs the browser with the agent if it is not paired yet, and then opens the agent. The panel itself is at `//<AGENT_HOST>/_obrador/`.

The deployer adds the app variables that an admin defines in the panel. It writes the result to `/data/env/app.prod.env` and `/data/env/app.dev.env`. The workspace's `.env` is a link to the development file.

Every process that the deployer starts also gets `PATH`, `HOME`, `USER`, `LOGNAME` and `LANG` from the deployer, and the development steps get `CI=true`. These values replace app variables with the same names.

The database is SQLite, opened with `bun:sqlite` through Drizzle's bun-sqlite driver. The deployer creates the production file and applies the migrations as user `app` before the release starts. Every connection must set `journal_mode = WAL`, `busy_timeout` and `foreign_keys = ON`, because two releases share the file for a few seconds during a traffic switch.

## Releases

A release id is the full commit SHA, or `seed` for the release built into the image. A release is a self-contained directory:

```text
/data/releases/<id>/
├── .output/        the Nitro build, with its dependencies bundled
├── drizzle/        the migrations of that commit
└── release.json    id and creation time
```

`/data/current` links to the active release. `/data/state/releases.json` records each release with its creation time, port, status and applied migrations, and whether a rollback left it behind. It also holds the pending approvals, the last deploy and the deploy mode set in the panel. If the deployer cannot read the file when it starts, it keeps a copy, starts new records with the release that `/data/current` links to, and asks for approval of each deploy.

Packaging accepts only `.output` and `drizzle` from the build. It stores symbolic links as written, without following them, and rejects any link under `drizzle/`. The build must contain `.output/server/index.mjs` and `drizzle/meta/_journal.json`.

## Migrations

- Migrations run before the new code starts, and a rollback does not undo them. So each migration must leave the previous release working: add first, and remove in a later deploy.
- "Pending" follows Drizzle's rule: a migration is pending when its journal entry is newer than the newest row in the migrations table.
- By that rule, Drizzle never applies a migration that is older than the newest applied one, for example a migration that was generated on a branch and merged late. The deployer refuses a release that contains such a migration, in the backup step and before it changes the database.
- When a migration is pending, the deployer first copies the production database to `/data/backups/pre-<id>.db.gz`.
- SQLite's `ALTER TABLE` is limited, and Drizzle rebuilds a table for the changes it cannot express. A rebuild is still one migration and must still leave the previous release working.
- Migrations run with foreign keys switched off on their connection. With foreign keys on, a table rebuild drops the old table inside a transaction, and its `ON DELETE CASCADE` deletes the child rows. Afterwards, the deployer runs `PRAGMA foreign_key_check` and warns about violations. The app's `db:migrate` must do the same for the development database.

## The `obrador` CLI

The CLI is the agent's only way to act on the infrastructure. It talks to the deployer over `/run/obrador/deployer.sock`, which offers these commands and nothing else.

| Command | Effect |
| --- | --- |
| `obrador deploy` | Publishes the current commit of `main`. Requires a clean working tree. Streams each step. |
| `obrador status [--json]` | Shows the active release, the last deploy, pending approvals and the preview state, and says when the website is offline |
| `obrador logs [--release <id>] [--deploy] [--preview] [--tail <n>]` | Shows the output of the active release by default. `--deploy` shows the build log of the last deploy, and `--preview` the dev server. |
| `obrador rollback [<id>]` | Points traffic at the previous release, or at the given one. Skips the releases that an earlier rollback left behind. Does not change data. |
| `obrador preview restart` | Restarts the preview server, and starts one that was stopped from the panel |
| `obrador preview accounts` | Shows the email, the password and the id of the two test accounts of the preview, a normal user and an admin |
| `obrador preview reset-accounts` | Deletes every account of the preview and creates the two test accounts again, with the same ids and new passwords |
| `obrador db reset-dev` | Deletes the development database, applies the migrations and runs the seed |
| `obrador env list` | Lists the names of the app variables, with values only for development |

The CLI exits with a non-zero code on failure and prints what to do next. In `approve` mode, `obrador deploy` records a request, prints the address where an admin approves it, and returns. The pipeline runs when an admin approves the request in the panel. When a release goes live, the requests made before its own are removed.

There is no CLI command to restore a database, to read production values, to start and stop releases, or to take the website offline and put it online. While the website is offline, a deploy and a rollback work as usual, and their result says that visitors do not see the release yet.

## Failure behavior

| Failure in | State afterwards |
| --- | --- |
| Snapshot, install, variable check, quality gate, build, package, backup | Production is untouched. The deploy log has the output. |
| Migration | The schema may have changed. The previous release keeps serving. |
| Start or health check | The new process is stopped. The previous release keeps serving. |
| After the traffic switch | The new release serves. `obrador rollback` goes back. |

Only one deploy, rollback or restore runs at a time. A second request fails at once with a message that says which operation is running.

Each command of the app has a time limit: 2 minutes for the check of the production variables, and 30 minutes each for the install, `check`, `build` and the migrations. The deployer stops a command that passes its limit, together with the processes that it started, and the step fails. Migrations run in one transaction, so a migrator that is stopped leaves the database as it was.

An admin can cancel a running deploy or rollback in the panel. The step that was running then fails with the message `Cancelled by <admin>.`
