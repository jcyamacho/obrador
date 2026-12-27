# Agent guide

This repository is a web app that runs inside an Obrador appliance. You change the app here. The
appliance checks, builds, migrates and publishes it through the `obrador` command.

The stack is TanStack Start (React, Vite, Nitro with Bun output), Tailwind CSS v4, shadcn/ui on
Base UI, Drizzle ORM on SQLite (`bun:sqlite`), Zod, and Better Auth as a separate service.
Versions are pinned exactly in `package.json`. Several of these libraries changed their APIs
recently, so read the skill for an area before you write code in it, and trust `bun run check`
over what you remember.

Bun is the runtime, the package manager, the type checker, the formatter and the test runner.
The appliance has no Node.js, npm or pnpm: use the Bun commands below and nothing else. It has no
Python either: when a task needs a script, write it in TypeScript and run it with `bun`.

## Rules

1. Finish every task with `bun run check`. When it passes, commit to `main` and stop there:
   tell the user the change is ready to review in the preview. Never publish on your own. Run
   `obrador deploy` only when the user asks you to publish. A deploy publishes the last commit
   of `main` and refuses a working tree with uncommitted changes.
2. Change the database schema only by following the `drizzle-migrations` skill. A deploy
   migrates the production database while the previous release still serves it, and a
   rollback does not undo a migration, so a change in the wrong order breaks the live site.
3. Keep the contract with the deployer:
   - `GET /healthz` answers 200 only when the server and the database respond, else 503.
   - The `build`, `start` and `check` scripts keep their names and meaning. `build` writes
     `.output/`, and `start` runs `.output/server/index.mjs` with Bun.
   - The server listens on the port in `PORT` and the address in `HOST`.
4. When `obrador deploy` fails, read its log with `obrador logs --deploy` and fix the cause
   before you deploy again. Do not retry without a change.

## Review before publishing

The user reviews every change in the preview and decides when it goes to production.

- The preview serves the working tree live, with the development database. The user sees your
  edits there as you make them, before any commit.
- Inside the appliance the preview answers at `http://localhost:5173`. Open that address in the
  built-in browser to show a change to the user and to check it yourself.
- Check every change to what a page shows in that browser before you commit it, and do not wait
  for the user to ask. The user of this repository asks for this check in each such task. So it
  counts as browser work that the current request asks for, also when the instructions of your
  interface say to open the browser only on request.
- Look at each page that you changed at widths of 320, 375 and 1280 pixels. At each width, no text
  is cut or covers another one, and the page does not scroll sideways: in the browser,
  the `scrollWidth` of `document.documentElement` is not greater than its `clientWidth`.
  `bun run check` does not see the layout, so it passes on a page that does not fit on a phone.
- That address skips the appliance's proxy. The dev server forwards `/_auth` and `/_media` to
  the services itself, as requests for the preview, so sign-in, pages that need a session and
  image uploads work there too. The user can also open the installation's preview host in
  their own browser.
- The preview opens signed out at both addresses, and its session is separate from the live
  site's. Check a change in each state it affects: signed out, signed in as a normal user and
  signed in as an admin. Signing out in the preview does not close it.
- The preview has its own accounts, which open nothing on the live site. `obrador preview accounts`
  shows the two that always exist, a normal user and an admin, with their passwords. Sign in with
  them yourself: never ask the user for an account or a password. The live site's accounts do not
  work in the preview.
- `obrador status` says whether the preview is on. A `sleeping` preview is on: it starts when
  it is opened, and the first page then takes longer to load. A `stopped` preview was stopped
  by the administrator: start it with `obrador preview restart` when you need to show a
  change. When the preview is off, tell the user that the change cannot be seen before it is
  published, and ask whether to publish.
- When the user asks to publish, run `obrador deploy` and report the result. One request
  publishes once: later changes wait for a new request.
- An installation can require an admin's approval for each deploy. `obrador deploy` then answers
  that the release waits for approval, and nothing is live yet. Say so, and give the user the
  address from the answer, where an admin approves it. Do not deploy the same commit again.
  `obrador status` shows when it is live.
- An administrator can take the website offline in the panel. `obrador deploy` and `obrador status`
  then say so, and the public address answers `503` with a page that says that the site is closed.
  That is not an error of the app: tell the user that only an administrator can put the website
  online, in the panel.
- Check a release at the public address of the website. A request sent directly to the port of the
  release carries no public host, so a page that needs a session answers `500` there.

## Updates of the template

This app started as a copy of the Obrador template. An update of the Obrador image brings a newer
template, but it does not change this repository. When the user asks what is new in Obrador, or
asks to update the app from it, follow the `update-from-template` skill. Do not copy code from
the Obrador repository on GitHub, because it can be ahead of the installed image.

The branch `obrador-template` belongs to that skill. Do not commit to it or delete it: it records
which template changes were already reviewed.

## Commands

| Command | Use |
| --- | --- |
| `bun run check` | Type check, lint, format check and tests. The deploy runs the same command and stops if it fails. |
| `bun run typecheck`, `bun run lint`, `bun fmt --check`, `bun test` | The four parts of `check`, one at a time. |
| `bun fmt` | Formats the project. Run it before `bun run check`. |
| `bun run db:generate --name <what_changed>` | Writes a SQL migration from the schema. Needs no database. |
| `bun run db:migrate` | Applies pending migrations to the development database and names them. Creates the file of the database if it is missing. |
| `bun run db:seed` | Loads the example data in `src/db/seed.ts` into the development database. |
| `bun --bun shadcn add <name>` | Adds a shadcn/ui component. Run it as the `shadcn-components` skill describes, or it can write nothing without an error. |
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
| `obrador deploy` | Publishes the current commit of `main`, or requests an admin's approval for it. |
| `obrador status` | Shows the active release, the state of the last deploy and the preview. |
| `obrador logs [--deploy] [--preview] [--release <sha>]` | Prints the active release's log, the last deploy's log with `--deploy`, or the preview server's log with `--preview`. |
| `obrador rollback [<sha>]` | Goes back to the previous release, or to the given one. It changes the code, not the data. |
| `obrador preview restart` | Restarts the preview server, or starts it when it is stopped. |
| `obrador preview accounts` | Shows the email, the password and the id of the preview's test user and test admin. |
| `obrador preview reset-accounts` | Deletes every account of the preview and creates the two test accounts again, with new passwords and the same ids. |
| `obrador db reset-dev` | Deletes the development database, applies the migrations and loads the seed. |
| `obrador env list` | Lists the names of the app's variables, with values for development only. |

## Where things go

- `src/routes/`: file-based routes. Routes under `_authed/` need a session, routes under
  `_admin/` need the admin role, and the rest are public. `src/routeTree.gen.ts` is generated
  and not committed. Never edit it.
- Declare each search parameter of a route with `searchParam` from `src/lib/search.ts`, as in
  `z.object({ page: searchParam(z.number()) })`. It ignores a value that is not valid. Without it,
  a wrong value in the URL makes the whole page answer `500`.
- `src/server/`: server functions, one file per feature, and the helpers they share. All
  database access and every read of `env` happens here or in server routes, never in components
  or route loaders. `bun run check` fails when browser code imports `src/db/` or `src/env.ts`:
  move that code into a server function, and do not relax `importProtection` in
  `vite.config.ts`. The preview only logs a warning and replaces the import with a mock, so a
  page can look as if it works there.
- `src/server/<name>.server.ts`: helpers that only server code calls. Browser code can import
  the other files in `src/server/`, because the build replaces each server function with an
  HTTP call. It does not replace a plain function. So put a helper that must stay on the server
  in a file whose name ends in `.server.ts`: `bun run check` fails when browser code imports it.
- `src/db/<table>.ts`: the queries on one table, as functions that take the database and the
  id of the user they act for. Server functions call them, and tests run them against a
  temporary file.
- `src/lib/`: code that imports neither the database nor `src/env.ts`, so the browser and the
  server can both use it. Put the Zod input schemas and the pure logic of a feature in a file
  here, so that forms and tests can import it.
- `src/lib/site.ts`: the values that describe the whole website, starting with its name. When a
  page or component needs the name, read it from `site`, and put any other value that several pages
  share about the website in the same object.
  - The name comes from the variable `SITE_NAME`. The text in the file shows only when that variable
    is not set. Before you change the name, run `obrador env list`. If it lists `SITE_NAME`, ask the
    user to set a variable with that name in the panel, for production and for development. If it
    does not, change the text in the file.
- `src/i18n/`: every text that a visitor sees, in one file for each language, such as `en.tsx`. A page
  or component reads them with `texts()` from `src/i18n/texts.ts`, as in `texts().login.title`, and
  holds no text of its own. When you add a page, add a group of texts for it.
  - Search engines show the description of a page under its title. The home page has one in
    `home.description`: replace it when you build the website. Give each other public page its own
    description, in its group of texts and in the `head` of its route, as the home page does.
  - Call `texts()` inside the component or the function that needs the text, never at the top level
    of a file. In a Zod schema, write the message as `{ error: () => texts().nameForm.enterName }`.
  - Write a text that holds a value as a function, such as `step: (position: number) => ...`. Do not
    join pieces of a sentence in a component, because other languages order them in another way.
  - To choose a text by a value, such as an error code, use the values as the keys of a group in the
    dictionary, and read the text with the value. Take the type of the value from that group, with
    `keyof Texts["<group>"]`, so that the type check finds a value without a text. When the value
    comes from another service, read the text with `messageFor` from `src/i18n/message-for.ts`, and
    show a general text when the group has none.
  - A message that only a developer reads, such as one in a log, stays in the code in English.
  - Before you write the website in another language or add a second one, read the `languages` skill.
- Before you build the website of a business, a person or an event, ask the user for the facts that
  it shows, such as the address, the opening hours, the contact details and the social media
  profiles. Never invent one. Leave out what the user does not give you, and say so. Keep the facts
  that several pages show in `src/lib/site.ts`.
- `src/db/` also holds the schema, the connection, the migration runner and the seed.
- `src/env.ts`: the environment variables. The deploy loads this file on its own before the
  build, so it must import only `zod` and nothing from the rest of the app.
- `src/components/ui/`: generated by shadcn and skipped by the linter and the formatter. Your
  own components go in `src/components/`.
- Before you write a component, look for one that does the job, in this order:
  `src/components/`, `src/components/ui/`, and the shadcn registry with
  `bun --bun shadcn search @shadcn -q <word>`. If the registry has it, install it. Write your
  own only when none of them fits, and build it from the components in `src/components/ui/`.
  The `shadcn-components` skill has the details.
- `src/styles/app.css`: the Tailwind theme. There is no `tailwind.config`. `src/styles/motion.css`
  holds the animation between pages. Beside the colors, the theme sets the font of the text
  (`--font-sans`), the font of the titles (`--font-heading`), and the width of the pages and the
  header (`--container-page`, as the class `max-w-page`). Change them there. A title that is not an
  `h1`, `h2` or `h3` needs the class `font-heading`.
- `tests/`: the tests, written with `bun:test`. The folder mirrors `src/`:
  `tests/<path>/<name>.test.ts` tests `src/<path>/<name>.ts`. Tests of `scripts/` go in
  `tests/scripts/`. No test file lives in `src/` or `scripts/`. Import the code under test
  through the `@/` alias with its file extension, as in `@/lib/<name>.ts`. The alias reaches
  only `src/`, so import anything else by relative path.
- Tests must not touch the development database, and a test that needs a server listens on a
  free port on `127.0.0.1`, never on a fixed one. A test that needs a database creates its own
  SQLite file in the system's temporary directory and applies the migrations to it.

## Motion

The website moves smoothly by default. Keep it that way in what you add, and change the style of
the motion when the design asks for it. When the design wants no animation at all, set `motion` to
`false` in `src/lib/site.ts`. That turns off everything that this section describes, so do not
remove classes from the components.

- Every navigation to another page is animated: the old page fades out and the new one fades in.
  `src/router.tsx` starts the animation and `src/styles/motion.css` defines it, so a new page needs
  no code for it. Do not add an enter animation to a whole page, because the two would run
  together.
- A change of only the search parameters, and `router.invalidate()`, update the page without that
  animation.
- An element that stays on screen from page to page, such as the site header, has a
  `view-transition-name`, which keeps it still while the page changes. When you replace the header
  or add a sidebar, give it one with a class such as `[view-transition-name:site-header]`.
- To make an element grow from one page into the next, such as a photo in a list that opens its
  own page, give it the same name on both pages. A name must be unique on the page, so include the
  id of the item in a list: `style={{ viewTransitionName: `photo-${id}` }}`.
- Content that appears after an action, such as a message or a new panel, fades in with
  `fade-in-0 duration-200 motion-safe:animate-in`. `Alert` already does.
- Animate only opacity, `translate` and `scale`, for 300 milliseconds or less. Turn off movement
  for visitors who ask for reduced motion: use the `motion-safe:` variant, or
  `@media (prefers-reduced-motion: no-preference)` in CSS.

## Environment variables

Declare every variable the server reads in `src/env.ts` and read it from the exported `env`
object. Do not read `process.env` anywhere else in app code, except for `SITE_NAME` in
`src/lib/site.ts`. An administrator sets the values,
one for production and one for development, in the Obrador panel. You can see the names with
`obrador env list` but never the production values. If a declared variable has no production
value, the deploy fails before the build and names it, so tell the user which variable to set.

The appliance itself provides `NODE_ENV`, `DATABASE_URL`, `PORT`, `AUTH_INTERNAL_URL`,
`APP_HOST`, `AGENT_HOST` and, only when the installation has a preview, `PREVIEW_HOST`. Nobody
sets these in the panel, and code that reads `PREVIEW_HOST` must work without it. It also
provides `SITE_NAME` when the installation has a name. A variable with that name in the panel
replaces it.

Variables reach the browser only through data that a server function returns. Never return a
secret.

## Database

The database is a single SQLite file, and `DATABASE_URL` is a `file:` URL. The running release,
the previous release during a deploy and the deployer all open the same file.

- SQLite and Postgres differ: Postgres types, functions and syntax do not work here.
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

## Files that users upload

Server functions and server routes must not receive a file, and a file that a user uploads must
not be stored in the database, in `public/` or anywhere in the repository. Images go to the
appliance's media service, as the `images` skill describes. Files in the repository are only
for images that are part of the design.

## Authentication

- Better Auth runs as a separate service under `/_auth` on the same origin. Do not install or
  configure Better Auth on this app's server, and do not create user, session or account
  tables here.
- Every account page an end user sees belongs to this app and is yours to change: `/login`,
  `/signup`, `/account`, `/change-password`, `/forgot-password` and `/reset-password`. They
  call the auth server's API under `/_auth/api` through the auth client.
- The pages the auth server itself serves under `/_auth/` (its own login, change password and
  recovery pages) are the administrator's fallback for when the app is broken. You cannot
  change them. Do not link to them from the app.
- A user who still has an initial password, or a temporary one from an admin, is sent to
  `/change-password` by every other signed-in page. That page lies outside `_authed/` for this
  reason. Keep that redirect.
- In the browser, sign-in, sign-up, sign-out and user administration go through the client
  exported by `src/lib/auth-client.ts`. That client throws when the server cannot be reached, so
  a form makes its call inside `problemOf` from `src/lib/form-request.ts`, which turns the
  failure into a message and lets the user send the form again.
- Never show the `message` of an error of the auth server, because it is always in English. Pass the
  error to `authErrorMessage` from `src/lib/auth-error.ts`, which finds the website's text for its
  code. When a page can get another code, add its text to `authError.byCode` in `src/i18n/`, or to
  `authError.byStatus` when the answer has only a status.
- On the server, `src/server/auth.ts` exports `getSession()`, `requireSession()` and
  `requireRole(role)`. They work in `beforeLoad`, loaders and server functions.
- Use `getSession()` on a page that everybody can open and that shows something different to
  signed-in users. It returns `null` when nobody is signed in, and also when the auth server does
  not answer, so the page still works. To protect a page or data, use `requireSession()` or
  `requireRole()`.
- Every server function that reads or writes user data must call `requireSession()` or
  `requireRole()` itself and filter its queries by the user it gets back. A route guard only
  decides what the browser shows, and anyone can call a server function directly.
- A server function never takes a user id from its input. The id comes from the session, and
  the input schema lists only the fields a user can set, so a request cannot reach another
  user's row or a column that is not meant to be edited. The exception is a function for admins
  that acts on another user: it calls `requireRole("admin")` before it uses the id.
- The photo on the account page at `/account` is the worked example of data that belongs to one
  user. Read the page's route, `src/server/account.ts`, `src/lib/account.ts` and
  `src/db/profiles.ts` before you build a feature with user-owned data.
- The name and the email belong to the auth server. The browser changes the name through the
  auth client, and the email cannot be changed from the app.
- The app cannot read the auth database. The `profiles` table holds a copy of each user's id,
  name and email, updated on every session lookup, plus the fields the app owns. At the start
  that is only the photo's id: add a column when the site needs another field about its users.
  Tables that belong to a user reference `profiles.id`.
- An admin can delete a user on the admin page, and that deletes the user's `profiles` row. For
  every foreign key to `profiles.id`, choose what happens to the rows: `onDelete: "cascade"`
  deletes them with the user, and `onDelete: "set null"` on a nullable column keeps them without
  an owner. Without `onDelete`, a user who has rows in that table cannot be deleted. When it is
  not clear whether the content must stay, ask the user.
- Deleting a user also deletes the photo, but not the other images the user uploaded, because
  a page can still show them. The photo goes first, because the `profiles` row holds the only
  record of its id. `src/lib/user-photo.ts` and `src/server/user-photo.ts` do this part. When
  another table stores image ids that belong to one user, read them in a server function like
  `readUserPhoto`, and delete those images in the `deleteImages` step of the admin page too.
- The admin page keeps its search and its page number in the URL, and the auth server does the
  searching and the paging. Do not load all users to filter them in the browser.
- The admin page blocks a user, deletes a user and resets a password through
  `src/lib/auth-admin.ts`. A password reset answers with a temporary password: show it to the
  admin once, and never store it, log it or send it to a server function.
- The preview and the live site share neither the accounts nor the data, so you can try every action
  of the admin page in the preview. To have another user to act on, open registration there or
  register one. If a test account stops working, run `obrador preview reset-accounts`. The two test
  accounts keep their ids, so rows of the development database that belong to them stay theirs.

## What you must not change, and what is out of reach

- Only migrations change the schema. Nothing in SQLite stops app code from doing it, so the
  rule is yours to keep: never run `drizzle-kit push`, and never run `CREATE`, `ALTER` or
  `DROP` from app code.
- Production variables, the production database file, the auth database, the proxy, the auth
  server, the media service and the deployer are out of reach by design. If a task seems to need
  one of them, tell the user what is needed. Do not look for a way around it.
- Keep the build version guard: the build id that `vite.config.ts` defines, the `/build-id`
  route, `src/lib/build-version.ts`, the `BuildVersionGuard` component from
  `src/components/build-version-guard.tsx` that the root route mounts, and the `fetch` and the
  cross-site check registered in `src/start.ts`. After a deploy, the guard makes a tab that
  still runs the previous build load the new one. Without it, that tab would fail on renamed
  files and server functions. Do not remove it, and do not call server functions around it.
- Keep the admin dock: the `AdminDock` component from `src/components/admin-dock.tsx` that the
  root route mounts, and `getAdminLinks` in `src/server/admin.ts`. It is the bar with which an
  admin opens the agent, the preview and the panel from every page of the website. It floats
  over the page, so a new header or layout does not need its links. The preview shows
  it only on an address with `?dock`, to an admin who is signed in there. You can change its colors
  in `src/components/admin-dock-bar.tsx` and the corner where it starts in
  `src/lib/dock-position.ts`. Only `AdminDock` imports the first of these files. It does so on
  demand, so that other visitors do not download the dock.
- Do not commit `.env`. In the appliance it links to the development variables.
- Keep the dev server options that let the preview work behind the proxy: any host name is
  allowed, Nitro's `accessControl` is off, and no fixed HMR host or port is set. Keep its proxy
  for `/_auth` and `/_media` as it is too: it presents every request to those services as a
  request for the preview, which is what keeps the live site's images and sign-in apart from the
  preview's.
