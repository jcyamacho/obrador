# Agent guide

Obrador is a self-hosted appliance: one container in which a coding agent edits, previews and
publishes a website. This repository builds that container image. It is not the website of an
installation.

## Layout

| Path | What it is |
| --- | --- |
| `appliance/` | The image: Dockerfile, s6 service definitions, Traefik configuration, init scripts |
| `services/auth/` | Sign-in server |
| `services/deployer/` | Deployer, its panel and the `obrador` CLI |
| `services/media/` | Image upload and serving |
| `template/` | The starting website, copied into each new installation |
| `docs/` | Architecture, security, operations and the deployer contract |

The three services and the template are independent Bun packages. Each has its own
`package.json` and `bun.lock`, and there are no workspaces. Add a dependency from inside its
package. The root `package.json` holds only the scripts below and takes no dependencies.

## Validation

- A package's `check` script type checks, lints, checks the format and runs the tests of that
  package. Run it for every package you changed.
- Run everything from the root. `bun run check` runs the four checks in parallel, and
  `bun run setup` installs the dependencies of the four packages exactly as their lockfiles
  record them. CI runs both before it builds the image.
- `bun run <package> <script>` runs one script of one package, where the package is `auth`,
  `deployer`, `media` or `template`: for example `bun run media check`. Arguments after the
  script name reach it.
- After a change to the template that can affect its build, also run `bun run template build`.
- No check covers `appliance/`, or what a service needs when it runs in the image: its start
  command, its user, its environment, and the files it reads from disk. Verify such a change by
  building and starting the image with `docker compose up --build`. If you cannot, report the
  change as unverified.

## Toolchain

- Bun is the only runtime and toolchain. The image has no Node.js. Type check, lint, format and
  test with Bun's built-in `bun check`, `bun lint`, `bun fmt` and `bun test`, and do not add
  another tool for those jobs.
- Inside a package script, call those built-ins with `--no-script`. Without the flag, a command
  whose name matches a script, such as `bun check`, runs that script again.
- Dependency versions are exact, with no ranges.
- The Bun version is pinned in the image's base tag, in the `packageManager` field and the
  `@types/bun` version of every `package.json`, and in the README. Change all of them together
  and refresh every lockfile.

## Code in `services/`

- Tests live in `tests/`, next to `src/`, and mirror its folders: `tests/<path>/<name>.test.ts`
  tests `src/<path>/<name>.ts`. A test file that covers a whole folder goes in the mirrored
  folder. Test helpers also live in `tests/`, and no test file lives in `src/`.
- The `@/` alias points to `src/`. Use it for every import whose target is outside the importing
  file's folder: write `@/<path>.ts`, never `../<path>.ts`. Use `./` for the same folder and the
  folders below it. Keep the file extension, `.ts` or `.tsx`, in every import.
- Tests import the code under test through `@/`. They import test helpers by relative path,
  because the alias reaches only `src/`.
- Before you change `services/deployer/`, read `services/deployer/AGENTS.md`. It holds the rules
  for the deployer's use of Hono and Bun, for the size of its files and for the panel.

## The template is product content

An installation copies `template/` once, at its first start. `template/AGENTS.md` and the skills
in `template/.agents/skills/` are written for the agent that works inside an installation, where
the template is the whole repository.

- When you work here, maintain those files as product documentation. Their workflow rules do
  not apply to you: they tell that agent to commit to `main` and to run `obrador` commands.
- Keep them true. When you change the template's structure, commands or conventions, update
  them in the same change.
- Edit a skill in `template/.agents/skills/`. The entries in `template/.claude/skills/` are
  links to it.
- An image update replaces the services of an existing installation but not its app. A template
  change does not reach existing installations, and their older apps run against the new
  services.

## Boundaries

- The design rests on one rule: the agent inside an installation cannot change the proxy, the
  auth server, the media service, the deployer or the production data. Before you change Unix
  users, file ownership or modes, sudo rules, which user runs a command, or the routing, read
  `docs/security.md` and `docs/architecture.md`. Keep the rule, and update those documents in
  the same change.
- The template and the deployer meet at `docs/deployer-contract.md`. Read it before you change
  either side: the template's scripts, health check, build output or migration layout, or the
  deployer's pipeline and CLI. Change both sides and the document together, and tell the user
  when a change would break apps made from an earlier template.
- `README.md` documents the configuration variables and `docs/operations.md` documents how an
  administrator runs an installation. Update them when a change alters what they describe.
