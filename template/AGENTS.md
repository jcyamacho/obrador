# Agent guide

This repository is a web app that runs inside an Obrador appliance. You change the app here. The
appliance checks, builds, migrates and publishes it through the `obrador` command.

The stack is TanStack Start (React, Vite, Nitro with Bun output), Tailwind CSS v4, shadcn/ui on
Base UI, Drizzle ORM on SQLite (`bun:sqlite`), Zod, and Better Auth as a separate service.
Versions are pinned exactly in `package.json`. Several of these libraries changed their APIs
recently, so read the skill for an area before you write code in it, and trust `bun run check`
over what you remember.

Bun is the runtime, the package manager, the type checker, the formatter and the test runner.
The appliance has no Node.js, npm or pnpm: use the Bun commands below and nothing else.

## Rules

1. Finish every task with `bun run check`. When it passes, commit to `main` and stop there:
   tell the user the change is ready to review in the preview. Never publish on your own. Run
   `obrador deploy` only when the user asks you to publish. A deploy publishes the last commit
   of `main` and refuses a working tree with uncommitted changes.
2. Change the database schema only in `src/db/schema.ts`, then run `bun run db:generate` and
   commit the files it writes. Never edit, rename or delete a file in `drizzle/` by hand.
3. Write every migration so that the code of the previous release still works after it runs.
   The migration is applied before the new code starts, and a rollback goes back to the old
   code without undoing the migration. Add first and remove later: a destructive change takes
   two deploys. This holds for the table rebuilds that SQLite needs too.
4. Keep the contract with the deployer:
   - `GET /healthz` answers 200 only when the server and the database respond, else 503.
   - The `build`, `start` and `check` scripts keep their names and meaning. `build` writes
     `.output/`, and `start` runs `.output/server/index.mjs` with Bun.
   - The server listens on the port in `PORT` and the address in `HOST`.
5. Add UI components with the shadcn CLI (`bun --bun shadcn add <name>`). Do not write or paste
   their code yourself.
6. When `obrador deploy` fails, read `obrador logs` and fix the cause before you deploy again.
   Do not retry without a change.

## Review before publishing

The user reviews every change in the preview and decides when it goes to production.

- The preview serves the working tree live, with the development database. The user sees your
  edits there as you make them, before any commit.
- Inside the appliance the preview answers at `http://localhost:5173`. Open that address in the
  built-in browser to show a change to the user and to check it yourself.
- That address skips the proxy, so nothing answers under `/_auth` there: public pages work, but
  sign-in, sign-up and pages that need a session do not. To review those, the user opens the
  installation's preview host in their own browser.
- After a schema change, run `bun run db:migrate` so the preview's database has it.
- `obrador status` says whether the preview is on. When it is off, tell the user that the
  change cannot be seen before it is published, and ask whether to publish.
- When the user asks to publish, run `obrador deploy` and report the result. One request
  publishes once: later changes wait for a new request.

## Skills

Read the skill before you start the work it covers:

| Before you | Read |
| --- | --- |
| add or change a route, a server function, a server route or route protection | `.agents/skills/tanstack-start/SKILL.md` |
| change the database schema in any way | `.agents/skills/drizzle-migrations/SKILL.md` |
| add a UI component or build UI from the existing ones | `.agents/skills/shadcn-components/SKILL.md` |
| add an image that users upload, or an upload control, to any feature | `.agents/skills/images/SKILL.md` |

## Commands

| Command | Use |
| --- | --- |
| `bun run check` | Type check, lint, format check and tests. The deploy runs the same command and stops if it fails. |
| `bun run typecheck`, `bun run lint`, `bun fmt --check`, `bun test` | The four parts of `check`, one at a time. |
| `bun fmt` | Formats the project. Run it before `bun run check`. |
| `bun run db:generate --name <what_changed>` | Writes a SQL migration from the schema. Needs no database. |
| `bun run db:migrate` | Applies pending migrations to the development database, and creates its file if missing. |
| `bun run db:seed` | Loads the example data in `src/db/seed.ts` into the development database. |
| `bun --bun shadcn add <name>` | Adds a shadcn/ui component. |
| `bun run build` | Production build. The deploy runs it for you. |
| `bun run dev` | Dev server. The appliance already runs one as the preview, so do not start another. |

Add a dependency with `bun add <name>`. It records an exact version. Commit `bun.lock` with
it: the deploy installs with `--frozen-lockfile`.

Run a tool from `node_modules` as `bun --bun <tool>`, so it runs under Bun. Inside a package
script, call the type checker and the formatter as `bun check --no-script` and
`bun fmt --no-script`: without the flag, `bun check` runs the `check` script again.

## The `obrador` command

| Command | Effect |
| --- | --- |
| `obrador deploy` | Publishes the current commit of `main`. |
| `obrador status` | Active release, state of the last deploy, preview. |
| `obrador logs [--release <sha>]` | Logs of the build, the release or the preview. |
| `obrador rollback [<sha>]` | Goes back to an earlier release. It changes the code, not the data. |
| `obrador preview restart` | Restarts the preview server. |
| `obrador db reset-dev` | Deletes the development database, applies the migrations and loads the seed. |
| `obrador env list` | Names of the app's variables, without production values. |

## Where things go

- `src/routes/`: file-based routes. Routes under `_authed/` need a session, routes under
  `_admin/` need the admin role, and the rest are public. `src/routeTree.gen.ts` is generated
  and not committed. Never edit it.
- `src/server/`: server functions, one file per feature. All database access happens here or in
  server routes, never in components or route loaders.
- `src/db/<table>.ts`: the queries on one table, as functions that take the database and the
  id of the user they act for. Server functions call them, and tests run them against a
  temporary file.
- `src/lib/`: code shared by the browser and the server. Put the Zod input schemas and the pure
  logic of a feature in a file here that imports neither the database nor `src/env.ts`, so that
  forms and tests can import it.
- `src/db/` also holds the schema, the connection, the migration runner and the seed. The deploy loads `src/env.ts` on
  its own before the build, so that file imports nothing from the rest of the app.
- `src/components/ui/`: generated by shadcn and skipped by the linter and the formatter. Your
  own components go in `src/components/`.
- `src/styles/app.css`: the Tailwind theme. There is no `tailwind.config`.
- Tests are `*.test.ts` files next to the code, written with `bun:test`. They must not open
  a port or touch the development database. A test that needs a database creates its own
  SQLite file in the system's temporary directory and applies the migrations to it.

## Environment variables

Declare every variable the server reads in `src/env.ts` and read it from the exported `env`
object. Do not read `process.env` anywhere else in app code. An administrator sets the values,
one for production and one for development, in the Obrador panel. You can see the names with
`obrador env list` but never the production values. If a declared variable has no production
value, the deploy fails before the build and names it, so tell the user which variable to set.

The appliance itself provides `NODE_ENV`, `DATABASE_URL`, `PORT`, `AUTH_INTERNAL_URL`,
`APP_HOST`, `AGENT_HOST` and, only when the installation has a preview, `PREVIEW_HOST`. Nobody
sets these in the panel, and code that reads `PREVIEW_HOST` must work without it.

Variables reach the browser only through data that a server function returns. Never return a
secret.

## Database

The database is a single SQLite file, and `DATABASE_URL` is a `file:` URL. The running release,
the previous release during a deploy and the deployer all open the same file.

- SQLite has no boolean, date or UUID types and almost no `ALTER TABLE`. Use the column forms
  and the migration rules in the migrations skill. Postgres syntax does not work.
- Adding a table, an index, a nullable column or a column with a constant default is a change
  in place. Changing an existing column makes drizzle-kit rebuild the whole table, and removing
  or renaming a column breaks the previous release. Read the skill before any of these.
- The driver is `bun:sqlite`, which is synchronous: a statement blocks the whole server while
  it runs. Keep queries small and indexed. Only one process writes at a time, and a writer that
  waits more than five seconds fails, so keep a write transaction to a few statements.
- Outside a transaction, `await` a query as usual. The callback of `db.transaction` must be a
  plain synchronous function: no `async`, no `await`, and every statement in it ends with
  `.run()`, `.all()` or `.get()`. With an `async` callback the transaction commits before
  the statements run and nothing is rolled back on an error.
- Foreign keys are enforced.
- In app code, reach the database only through the `db` object that `src/db/index.ts`
  exports. It applies the connection settings that sharing the file requires.

## Images

- Images that users upload go to the appliance's media service under `/_media`, never to this
  app. No server function or server route may receive a file, and no uploaded file may be
  stored in the database or the repository.
- A table stores only the id of an image. A server function that stores an id it received
  must first confirm with the media service that the caller may use the image, unless the row
  already stores that same id. A user may use their own uploads, and an admin may use any
  image, so the admins of a site can share one pool of images.
- Pages show an image through the picture helper in `src/components/picture.tsx`.
- The media service, its limits and its storage are out of reach, like the auth server. Read
  the images skill before you add an image to a feature.

## Authentication

- Better Auth runs as a separate service under `/_auth` on the same origin. Do not install or
  configure Better Auth on this app's server, and do not create user, session or account
  tables here.
- Every account page an end user sees belongs to this app and is yours to change: `/login`,
  `/signup`, `/account`, `/change-password`, `/forgot-password` and `/reset-password`. They
  call the auth server's API under `/_auth/api` through the auth client.
- The pages the auth server itself serves under `/_auth/` (its own login, change password and
  recovery pages) are the administrator's fallback for when the app is broken. You cannot
  change them, and no link in the app may lead a user to them.
- A user who still has an initial password is sent to `/change-password` by every other
  signed-in page. That page lies outside `_authed/` for this reason. Keep that redirect.
- In the browser, sign-in, sign-up, sign-out and user administration go through the client
  exported by `src/lib/auth-client.ts`.
- On the server, `src/lib/auth.ts` exports `getSession()`, `requireSession()` and
  `requireRole(role)`. They work in `beforeLoad`, loaders and server functions.
- Every server function that reads or writes user data must call `requireSession()` or
  `requireRole()` itself and filter its queries by the user it gets back. A route guard only
  decides what the browser shows, and anyone can call a server function directly.
- A server function never takes a user id from its input. The id comes from the session, and
  the input schema lists only the fields a user may set, so a request cannot reach another
  user's row or a column that is not meant to be edited.
- The account page at `/account` is the worked example of data that belongs to one user. Read
  its route, `src/server/account.ts`, `src/lib/account.ts` and `src/db/profiles.ts` before
  you build a feature with user-owned data.
- The name and the email belong to the auth server. The browser changes the name through the
  auth client, and the email cannot be changed from the app.
- The app cannot read the auth database. The `profiles` table holds a copy of each user's id,
  name and email, updated on every session lookup, plus the fields the app owns. Tables that
  belong to a user reference `profiles.id`.

## What you must not change, and what is out of reach

- Only migrations change the schema. Nothing in SQLite stops app code from doing it, so the
  rule is yours to keep: never run `drizzle-kit push`, and never run `CREATE`, `ALTER` or
  `DROP` from app code.
- Production variables, the production database file, the auth database, the proxy, the auth
  server and the deployer are out of reach by design. If a task seems to need one of them, tell
  the user what is needed. Do not look for a way around it.
- Keep the build version guard: the build id that `vite.config.ts` defines, the `/build-id`
  route, `src/lib/build-version.ts`, the guard mounted in the root route, and the `fetch` and
  the cross-site check registered in `src/start.ts`. After a deploy it makes a tab that still
  runs the previous build load the new one, where it would otherwise fail on renamed files and
  server functions. Do not remove it, and do not call server functions around it. After a
  change to it or to the Vite configuration, run `bun run test:build`.
- Do not commit `.env`. In the appliance it links to the development variables.
- Keep the dev server options that let the preview work behind the proxy: any host name is
  allowed, and no fixed HMR host or port is set. Keep its proxy for `/_auth` and `/_media`
  as it is too: it presents every request to those services as a request for the preview,
  which is what keeps the live site's images and sign-in apart from the preview's.
