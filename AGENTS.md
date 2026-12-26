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
| `railway/` | The configuration of the doors of an installation on Railway, which `docs/railway.md` explains |
| `docs/` | Architecture, security, operations, the deployer contract and decision records |

The three services and the template are independent Bun packages. Each has its own
`package.json` and `bun.lock`, and there are no workspaces. Add a dependency from inside its
package. The root `package.json` holds only the scripts below and takes no dependencies.

## Validation

- Run commands from the repository root. `bun run <package> <script>` runs one script of one
  package, where the package is `auth`, `deployer`, `media` or `template`. Arguments after the
  script name reach the script.
- After you change a package, run `bun run <package> check`. It type checks, lints, checks the
  format and runs the tests of that package.
- `bun run check` runs the checks of all four packages in parallel, and `bun run setup` installs
  their dependencies exactly as their lockfiles record them. CI runs both before it builds the
  image.
- After a change to the template that can affect its build, also run `bun run template build`.
- No check covers `appliance/`, or what a service needs when it runs in the image: its start
  command, its user, its environment, and the files it reads from disk. Verify such a change by
  building and starting the image with `docker compose up --build`. If you cannot, report the
  change as unverified. `appliance/smoke-test.sh <image>` starts a built image, both as
  process 1 and under another init, and waits until its services are healthy and the website
  answers. It then checks that the website shows its name, that the preview's accounts and
  images need the preview pass, and that a door leads to the installation. CI runs it before it
  publishes the image.

## Toolchain

- Bun is the only runtime and toolchain. The image has no Node.js. Type check, lint, format and
  test with Bun's built-in `bun check`, `bun lint`, `bun fmt` and `bun test`, and do not add
  another tool for those jobs.
- fallow is the one exception. It checks the import boundaries between the folders of a package,
  which that package's `.fallowrc.json` declares. Its launcher expects Node.js, so run it under
  Bun with `bun --bun x fallow`.
- Inside a package script, call those built-ins with `--no-script`. Without the flag, a command
  whose name matches a script, such as `bun check`, runs that script again.
- Dependency versions are exact, with no ranges.
- The Bun version is pinned in the image's base tag (`BUN_IMAGE` in `appliance/Dockerfile`), in
  the `packageManager` field of every `package.json`, in the `@types/bun` version of each
  package, and in the README. CI reads it from the root `package.json`. Change all of them
  together and refresh every lockfile.

## Services

- Before you change a service, read `services/AGENTS.md`. It holds the rules for tests and
  imports in every service, and for the use of Bun, Zod and Hono.
- Before you change `services/deployer/`, also read `services/deployer/AGENTS.md`. It holds the
  rules for the size of the deployer's files and for its panel.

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
- An image update replaces the services of an existing installation but not its app, so older
  apps run against the new services. A template change reaches an existing installation only when
  its agent adds it with the `update-from-template` skill, which reads the template from the
  image.
- That skill needs three things: the template in `/opt/obrador/template`, the first commit of the
  workspace as an exact copy of the template, and the subject of that commit. Change them only
  together with the skill, and keep it working for workspaces that already exist. It also reads
  the commit of the image from `/opt/obrador/revision`, which is empty in a local build.
- That skill sends an agent to the commit messages of this repository for the reason of a change. In
  a commit that changes the template, say what a website gains and what must be added together.

## Boundaries

- The design rests on one rule: the agent inside an installation cannot change the proxy, the
  auth server, the media service, the deployer or the production data. Before you change Unix
  users, file ownership or modes, sudo rules, which user runs a command, or the routing, read
  `docs/security.md` and `docs/architecture.md`. Keep the rule, and update those documents in
  the same change.
- The auth server and the parts that call it, which are the deployer, the media service and the
  template, meet at `docs/auth-contract.md`. Read it before you change the auth server's routes,
  answers, address or Better Auth version, or how one of those parts calls the auth server.
  Change both sides and the document together, and tell the user when a change would break
  websites made from an earlier template.
- The template and the deployer meet at `docs/deployer-contract.md`. Read it before you change
  either side: the template's scripts, health check, build output or migration layout, or the
  deployer's pipeline and CLI. Change both sides and the document together, and tell the user
  when a change would break apps made from an earlier template.
- `README.md` documents the configuration variables and `docs/operations.md` documents how an
  administrator runs an installation. Update them when a change alters what they describe.
