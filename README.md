# Obrador

Your own website, changed by an AI agent when you ask for it. You run one container and get a working website with sign-in, a chat with a coding agent that edits the website, a live preview of every change, and a panel to publish changes or go back to an earlier version. You need no terminal, no CI pipeline and no hosting setup beyond the container.

**Watch the tutorial** (2 minutes). The video starts muted, so turn the sound on to hear the narration.

https://github.com/user-attachments/assets/1de591b5-5720-49d6-85dd-7333f3c735cc

## How it works

1. **Ask the agent.** Describe the change in your own words in the agent's chat: "add an opening hours section", "make the menu a page".
2. **Look at it.** While the agent works, the preview shows the change with example data. Your visitors do not see it yet.
3. **Publish.** Tell the agent to publish. If publishing needs your approval, the change then waits in the panel until you approve it. The new version replaces the old one only after it has started and answers correctly.

If a published version has problems, one click in the panel puts the previous version back. Going back changes the code, not the data.

Every day, Obrador backs up the website's data and the sign-in accounts. It also backs up the website's data before every change to its structure. The backups stay in the same volume as the data and do not include the uploaded images, so also keep your own copy of the volume (see [Run it](#run-it)).

The agent cannot change the parts that let you recover from its mistakes: the sign-in, the panel and the publishing system. It cannot open your production data either: the code it writes reaches that data only after it is published. A broken website never locks you out.

## Run it

You need Docker. The agent also needs access to a model, and you can give it in two ways:

- **With Claude, when you start the container**, as below. Set a [Claude API key](https://platform.claude.com), or a Claude subscription token from `claude setup-token`. Claude Code is then installed for you.
- **With the provider that you choose, later.** Leave the credential out. Then install a provider, such as Claude Code or Codex, from the agent's interface and sign in to it.

The agent's work is billed to that key or account, or counts against that subscription.

```sh
docker run -d --name obrador -p 80:8080 -v obrador-data:/data --shm-size=1g \
  -e APP_HOST=app.localhost \
  -e AGENT_HOST=agent.localhost \
  -e PREVIEW_HOST=preview.localhost \
  -e ADMIN_EMAIL=you@example.com \
  -e ADMIN_PASSWORD=choose-an-initial-password \
  -e ANTHROPIC_API_KEY=sk-ant-... \
  ghcr.io/jcyamacho/obrador:latest
```

Or, with Docker Compose, save this as `compose.yaml` and run `docker compose up -d`:

```yaml
services:
  obrador:
    image: ghcr.io/jcyamacho/obrador:latest
    restart: unless-stopped
    ports: ["80:8080"]
    shm_size: "1gb"
    environment:
      APP_HOST: app.localhost
      AGENT_HOST: agent.localhost
      PREVIEW_HOST: preview.localhost
      ADMIN_EMAIL: you@example.com
      ADMIN_PASSWORD: choose-an-initial-password
      ANTHROPIC_API_KEY: sk-ant-...
    volumes: ["obrador-data:/data"]
volumes:
  obrador-data:
```

Then open `http://agent.localhost/`. Browsers send every `*.localhost` address to your own machine, so this works without DNS changes.

Everything is stored in the `obrador-data` volume: your website's code, its versions, the databases, the uploaded images and the backups. If you keep that volume, you keep the installation. If you lose it, you also lose the backups inside it, so copy the volume elsewhere regularly or use your platform's volume backups.

### On Railway

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template/obrador)

Railway runs Obrador without a server or a domain of your own, and handles HTTPS. The button opens a form that asks for the name of what you build and your email, and then creates the services. Use the Hobby plan or a higher one.

[Obrador on Railway](docs/railway.md) explains the [first sign-in](docs/railway.md#first-sign-in), the cost, your own domain, updates and backups.

### On your own domain

Point the addresses of your website, the agent and the preview at the server, for example `example.com`, `agent.example.com` and `preview.example.com` (a wildcard record, `*.example.com`, covers the last two), and set:

```sh
APP_HOST=example.com          # or app.example.com
AGENT_HOST=agent.example.com
PREVIEW_HOST=preview.example.com
COOKIE_DOMAIN=example.com     # one sign-in for the website and the agent
```

If a platform or proxy in front of Obrador handles HTTPS, you need nothing else. To let Obrador get HTTPS certificates itself, add `TLS_MODE=acme` and `ACME_EMAIL`, and map the server's ports 80 and 443 to the container's ports 8080 and 8443.

## First setup

Sign in on the agent's address with the admin email and password, and choose your own password. You then see the panel, where a getting-started guide takes you through the remaining steps: choose whether changes publish at once or wait for your approval, open the agent, and check the model credential.

While you are signed in as admin, every page of your website shows a small bar with three buttons: edit with the agent, see the same page in the preview, and open the panel. Only admins see the bar. The preview opens signed out, so you can look at a change as a visitor, and you can sign in there with a test account: the panel shows one of a normal user and one of an admin. If it covers something, drag it to another place, and your browser remembers it.

The agent accepts only browsers that are linked to it. The bar and the panel link your browser the first time that you open the agent from them.

![The panel with its getting-started guide](docs/images/panel.png)

You manage the website in the panel:

- **Overview**: the version that is live now, the agent and the preview with buttons to open, stop and start them, the memory in use by each part, the earlier versions kept for going back (5 by default), and "go back to this version". The agent's card also has "Link another device", which creates a link that works once and gives another device access to the agent.
- **Approvals**: when publishing needs your approval, the agent's changes wait here with a list of what they change.
- **Logs**: the build log of each publish and the output of each version.
- **Variables**: keys your website needs, such as a payments key, with one value for the live website and one for the preview. The agent never sees the live values. A new live value takes effect at the next publish, or when you restart the live version from this page.
- **Backups**: restore the website's data from before a change or from one of the last seven daily backups. The data that a restore replaces becomes a backup too. The sign-in accounts can only be restored by hand, as [Operations](docs/operations.md#restoring-the-auth-database) explains, and a deleted image cannot be restored.

The Overview page has the buttons that open the website, the agent and the preview.

## Your website's users

The starting website already has sign-up, sign-in, password recovery and an account page for each user. Password recovery and email verification need an email server, set with `SMTP_URL` and `MAIL_FROM`. Without one, your users cannot recover a forgotten password by themselves, but you can give them a temporary one. As admin, you see everyone who signed up, can make other people admins, can block or delete users, and can close sign-up.

![The admin page of the starting website](docs/images/admin.png)

After that, you decide what the website becomes: ask the agent for pages, forms, data and design, and it keeps these features working.

### Images

Product photos, avatars and other images are uploaded through a media service that is part of Obrador, not of your website's code. Any signed-in user can upload JPEG, PNG, WebP, GIF or AVIF images. By default, each file can be up to 20 MB, and each user can store 200 MB of images (2 GB for an admin). You can change these limits with the `MEDIA_` settings in [Configuration](#configuration).

The media service removes camera data, such as the location, from each upload. It also stores three resized copies of each image, up to 320, 800 and 1600 pixels wide, so pages load quickly on phones. A deleted image disappears from the website at once, and its files are removed at most 30 days later. Images uploaded in the preview are kept apart from the live website's images.

## Configuration

Only four values are required: `APP_HOST`, `AGENT_HOST`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Every other value has a default or is generated at the first start.

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_HOST` | | Address of your website |
| `AGENT_HOST` | | Address of the agent and the panel |
| `PREVIEW_HOST` | No preview | Address of the live preview |
| `SITE_NAME` | `Obrador` | Name shown on your website, the panel and the admin sign-in. See [operations.md](docs/operations.md#the-name-of-the-website) to change it later |
| `PREVIEW_IDLE_MINUTES` | `15` | Minutes without use after which the preview stops until it is opened again. `0` keeps it running. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | | First admin; the password must be changed at the first sign-in |
| `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` | Choose a provider in the agent | Claude credential for the agent. With it, Claude Code is installed at the first start. |
| `COOKIE_DOMAIN` | One sign-in per address | Parent domain for a single sign-in across addresses |
| `DEPLOY_MODE` | `auto` | Starting publishing mode: `auto` or `approve`. You can change it later in the panel. |
| `SMTP_URL`, `MAIL_FROM` | No email | Email verification and password recovery for your users |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Off | Sign in with GitHub |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Off | Sign in with Google |
| `GIT_REMOTE_URL`, `GIT_REMOTE_TOKEN` | No copy | Pushes every published version to a Git repository you own |
| `TRUSTED_PROXIES` | Private addresses | Addresses of the proxies in front, so that each visitor has their own limit of sign-in attempts. See [operations.md](docs/operations.md#proxies-in-front-of-the-appliance) |
| `CLIENT_IP_HEADER` | `X-Forwarded-For` | Header with the visitor's address, for a platform that sets one of its own, such as `X-Real-IP` on Railway. See [operations.md](docs/operations.md#proxies-in-front-of-the-appliance) |
| `TLS_MODE`, `ACME_EMAIL` | `off` | `acme` makes Obrador request HTTPS certificates itself |
| `AGENT_GATE` | `session` | `pairing` removes the admin sign-in in front of the agent so that its native apps can connect |
| `RELEASES_KEEP` | `5` | Versions kept for going back |
| `DEPLOY_HEALTH_TIMEOUT` | `60` | Seconds a new version has to start answering |
| `MEDIA_MAX_FILE_MB` | `20` | Largest image file a user can upload, in MB (at most 1024) |
| `MEDIA_USER_QUOTA_MB`, `MEDIA_ADMIN_QUOTA_MB` | `200`, `2048` | Image storage per user and per admin, in MB |
| `AUTH_SECRET` | Generated | Signs sessions |
| `PORT` | `8080` | Port the container listens on |

### Image tags

| Tag | What it is |
| --- | --- |
| `latest` | The main branch, updated on every change |
| `1`, `1.2`, `1.2.3` | Released versions; pin one for an installation you depend on |

Updating the image updates Obrador itself. Your website, its versions and its data stay in the volume. To also bring new template features and fixes into your website, ask the agent, as [Operations](docs/operations.md#updating-the-website-from-the-template) explains.

## Under the hood

One container with one volume. Inside it, separate Unix users keep the agent away from the parts it must not change.

![How Obrador works: the agent edits the workspace and asks the protected deployer to publish the live website. Each database lives in the /data volume](docs/images/architecture.svg)

| Part | Built with |
| --- | --- |
| Proxy | Traefik |
| Sign-in | Better Auth, as its own service |
| Images | The Obrador media service, with sharp for resizing |
| Agent | T3 Code, with Claude Code or another provider that it supports |
| Publishing | The Obrador deployer, its `obrador` CLI and the panel |
| Starting website | TanStack Start, Tailwind CSS v4, shadcn/ui |
| Data | SQLite with Drizzle: separate files for the live website, the preview and sign-in |
| Runtime | Bun |

More in [Architecture](docs/architecture.md), [Security](docs/security.md), [Operations](docs/operations.md), [Obrador on Railway](docs/railway.md), the [deployer contract](docs/deployer-contract.md) that the website must keep, and the [auth contract](docs/auth-contract.md) that the auth server keeps for the parts that call it.

## Contributing

Each part is an independent Bun package. Bun 1.5.0 runs the code and installs, type checks, lints, formats and tests each package.

```text
appliance/          the image: Dockerfile, s6 services, Traefik config, init scripts
services/auth/      sign-in server
services/deployer/  deployer, `obrador` CLI and panel
services/media/     image upload and serving
template/           starting website, copied into a new installation
railway/            configuration of the doors on Railway
docs/               architecture, security, operations, deployer contract
```

```sh
bun run setup            # install the dependencies of the four packages
bun run check            # type check, lint, format check and tests of the four packages, in parallel
bun run media check      # one script of one package: auth, deployer, media or template
bun run template build
```

[AGENTS.md](AGENTS.md) has the conventions for changing the code.

To run the stack from source, put `ADMIN_EMAIL`, `ADMIN_PASSWORD` and the model credential in a `.env` file next to `compose.yml`, then run:

```sh
docker compose up --build                                  # build the image from source
docker compose -f compose.yml -f compose.dev.yml up --build  # also mount the service sources
```

[GitHub Actions](.github/workflows/image.yml) runs the checks and then publishes the image to `ghcr.io/jcyamacho/obrador` on every push to `main` and every `vX.Y.Z` tag.
