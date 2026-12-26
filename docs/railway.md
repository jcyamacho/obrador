# Obrador on Railway

On [Railway](https://railway.com), an installation is one project with three services. Railway handles HTTPS and gives each service an address, so you need no domain, no DNS changes and no server.

| Service | What it does | Image | Volume | Its address opens |
| --- | --- | --- | --- | --- |
| `Website` | The whole installation | Obrador | One, at `/data` | Your website |
| `Agent` | A door to `Website` | Caddy | None | The agent and the panel |
| `Preview` | A door to `Website` | Caddy | None | The preview |

Obrador needs an address for each of its three parts, and Railway gives a service only one address of its own. A door is a small proxy that has an address and sends every request to `Website` over the project's private network. It stores nothing and used about 12 MB of memory in a local test. The reasons are in [ADR-0009](decisions/0009-give-each-host-an-address-with-a-door-on-platforms-with-one-address-per-container.md).

## Plan and cost

Use the Hobby plan or a higher one. The Free and Trial plans limit a service to 1 GB of memory or less and a volume to 0.5 GB. In a local test, a new installation used about 850 MB of memory with the preview open and 380 MB of disk, before the agent did any work.

Railway charges for the memory and the processor time that the services use. You can stop the agent and the preview in the panel to use less memory.

## Services and variables

These are the settings of the [template](#create-the-template). To install without a template, create the three services by hand with the same settings, in an empty project.

The names of the services matter: the variables refer to them, and Railway can use the name of a service in its address.

### Website

| Setting | Value |
| --- | --- |
| Source | Docker image `ghcr.io/jcyamacho/obrador:latest` |
| Volume | Mounted at `/data` |
| Public networking | HTTP, port `8080` |
| Health check path | `/_auth/healthz` |

| Variable | Value | Purpose |
| --- | --- | --- |
| `SITE_NAME` | Asked at the deploy | Name of what you build, shown on the website, the panel and the sign-in page |
| `ADMIN_EMAIL` | Asked at the deploy | Email of the first admin |
| `ADMIN_PASSWORD` | `${{secret(24)}}` | Initial password, to be changed at the first sign-in |
| `ANTHROPIC_API_KEY` | Asked at the deploy, optional | Claude API key for the agent |
| `CLAUDE_CODE_OAUTH_TOKEN` | Asked at the deploy, optional | Claude subscription token from `claude setup-token`, instead of the API key |
| `APP_HOST` | `${{RAILWAY_PUBLIC_DOMAIN}}` | Address of the website |
| `AGENT_HOST` | `${{Agent.RAILWAY_PUBLIC_DOMAIN}}` | Address of the agent and the panel |
| `PREVIEW_HOST` | `${{Preview.RAILWAY_PUBLIC_DOMAIN}}` | Address of the preview |
| `PORT` | `8080` | Port for the health check |
| `CLIENT_IP_HEADER` | `X-Real-IP` | Header where Railway sends the address of the visitor, so that each visitor has their own limit of sign-in attempts |
| `RAILWAY_SHM_SIZE_BYTES` | `1073741824` | Shared memory for the agent's browser, which needs more than the default 64 MB |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `30` | Time for the services to stop before Railway ends them |

The other variables of the [README](../README.md#configuration) work too. Leave `TLS_MODE` unset, because Railway handles HTTPS. Leave `COOKIE_DOMAIN` unset with Railway's own addresses, because browsers do not share a sign-in between them.

### Agent and Preview

Both doors have the same settings.

| Setting | Value |
| --- | --- |
| Source | Docker image `caddy:2-alpine` |
| Start command | `/bin/sh -c 'echo "$CADDYFILE" > /etc/caddy/Caddyfile && exec caddy run --config /etc/caddy/Caddyfile'` |
| Public networking | HTTP, port `8080` |

| Variable | Value |
| --- | --- |
| `OBRADOR_ADDRESS` | `${{Website.RAILWAY_PRIVATE_DOMAIN}}:8080` |
| `CADDYFILE` | The content of [`railway/Caddyfile`](../railway/Caddyfile), with its line breaks |

A door has no health check of its own. While `Website` starts, the doors answer with an empty page and the status `502`.

## First sign-in

1. Wait until the three services are active.
2. In the `Website` service, open **Variables** and copy the value of `ADMIN_PASSWORD`.
3. Open the address of the `Agent` service. Sign in with your email and that password, and choose your own password.
4. Follow the getting-started guide in the panel.

The Railway project gets its name from Railway, not from `SITE_NAME`. You can change it in the settings of the project.

The website and the agent have separate addresses without a common domain, so you sign in once on each of them, with the same account.

## Your own domain

1. In Railway, add a custom domain to each service, and create the DNS records that Railway shows. For example: `example.com` on `Website`, `agent.example.com` on `Agent` and `preview.example.com` on `Preview`.
2. When the three domains work, change these variables of `Website`:

   ```text
   APP_HOST=example.com
   AGENT_HOST=agent.example.com
   PREVIEW_HOST=preview.example.com
   COOKIE_DOMAIN=example.com
   ```

3. Deploy the change. One sign-in now covers the website and the agent. Railway's own addresses stop working for this installation.

## Updates and backups

- **Updates.** Railway can install new images by itself: in the settings of the `Website` service, under **Source**, select **Configure Auto Updates**. The doors do not depend on the version of Obrador. Turn it on for them too if you want new versions of Caddy. Your website is unavailable for a short time while `Website` updates. Publishing from the agent does not cause this.
- **Backups.** The backups of Obrador are in the same volume as the data. To survive the loss of the volume, open the **Backups** tab of the `Website` service and choose a schedule. No schedule is on by default.

## Create the template

A template makes the installation a form with two required fields, `SITE_NAME` and `ADMIN_EMAIL`, and one button. You create it once, in the Railway account that owns it:

1. Open [your workspace's templates](https://railway.com/workspace/templates) and select **New Template**.
2. Add the three services with the settings of [Services and variables](#services-and-variables). To add the volume, right-click the `Website` service and select **Attach Volume**.
3. Leave `SITE_NAME`, `ADMIN_EMAIL`, `ANTHROPIC_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` empty, mark the last two as optional, and give each variable its purpose as the description.
4. Create the template and deploy it to a new project.
5. Check the new installation:
   - The three services are active, the doors kept the line breaks of `CADDYFILE`, and the website answers at the address of `Website` with the name from `SITE_NAME`.
   - You can sign in at the address of `Agent`, open the agent and open the preview.
   - `obrador deploy`, which you can ask the agent to run, publishes a change. This is the check that Railway lets the deployer start processes as other Unix users.
   - After four sign-in attempts with a wrong password within 10 seconds, the sign-in page says that there are too many requests. If it does not, the auth server does not see the address of the visitor: see [Proxies in front of the appliance](operations.md#proxies-in-front-of-the-appliance).
6. Publish the template, and put its button in the README, with the code of the template:

   ```md
   [![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/new/template/CODE)
   ```
