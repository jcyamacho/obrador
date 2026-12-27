# Operations

Day-to-day tasks for the person who runs an Obrador installation. Most of them happen in the panel at `https://<AGENT_HOST>/_obrador/`, which requires an admin sign-in.

## The panel

| Page | What it does |
| --- | --- |
| Overview | Shows the website with its live version, the agent and the preview, each with its state and its controls: open, and turn off or on. Shows the memory in use, divided by part. Lists releases with their state and rolls back. Also shows how many images the website stores and their total size, and downloads [a copy of the code](#downloading-the-code). |
| Logs | Build log of each deploy and output of each release |
| Approvals | In `approve` mode: shows the diff of each requested deploy and approves or rejects it |
| Variables | App variables for production and development, and a button that restarts the active release. Production values are write-only. |
| Backups | Lists database backups and restores one |

To open the agent, press "Open" on the agent's card of the Overview page, or "Edit with the agent" on the bar that admins see on the website. Both lead to `/_obrador/agent` on the agent host, which pairs the browser with T3 Code if it is not paired yet. If the agent cannot be opened, the Overview page appears and says why. The agent host itself (`/`) does not pair a browser: T3 Code asks for a token there.

To give another device access, press "Link another device" on the agent's card ("Link device" on a phone). The card then shows a T3 Code pairing link that works once. Open it on that device.

The memory figures are resident memory. A page that several processes share counts once for each of them, so the figures run a little high.

The Overview page updates every 5 seconds without a reload, and the Logs page every 2 seconds. An open log stays at its newest line. Scroll up to read an earlier part, and scroll back to the end to follow the log again. Every page of the panel shows how many deploys wait for approval, in the menu and in the title of the browser tab, and shows a message when a new one arrives. A tab in the background checks every 30 seconds, or less often if the browser slows it down.

The page with the test accounts of the preview has a button to copy each email and password. A browser allows it only over HTTPS or on `localhost`. Otherwise the button selects the text, so that you can copy it yourself.

## First start

1. The init step creates the directories, generates the auth secret in `/data/secrets`, and creates the workspace from the seed app.
2. The deployer starts the seed release built into the image, so the app answers at once.
3. Sign in on the agent host with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. You must change the password before you can do anything else.
4. In the panel, press "Open" on the agent's card. The app's repository, `/data/workspace`, is registered as a T3 Code project on the first start. If the project is missing, add that directory as a project from T3 Code.

If the admin account is lost (for example, because the last admin removed its own admin role), restart the appliance. When no admin who can sign in exists at start, the account for `ADMIN_EMAIL` becomes admin again with the password from `ADMIN_PASSWORD`, and it must change that password at the next sign-in. A blocked admin does not count as one who can sign in.

## The name of the website

`SITE_NAME` is the name on the website, in the panel and on the sign-in page of the agent host. Without it, they show `Obrador`. The parts read it when they start, so restart the appliance after you change it.

To change only the name on the website, add a variable `SITE_NAME` on the Variables page of the panel, one for production and one for development. The one for production takes effect when you restart the active release there.

A website created from an older image does not read `SITE_NAME`. Its name is in its code, so ask the agent to change it. The panel and the sign-in page show the variable in every installation.

## Users

The admin page of the starting website, `/admin` on the app host, lists the users, newest first and 25 on each page. To find a user on any page, search for a part of the email address. The menu of each user has these actions:

| Action | Effect |
| --- | --- |
| Make admin, Make user | Changes the role. |
| Reset password | Shows a temporary password once, for you to give to the user. The old password stops working, the user is signed out everywhere, and the user must choose a new password after signing in with the temporary one. This works without an email server. |
| Block, Unblock | Signs the user out everywhere and refuses new sign-ins until you unblock the user. Nothing is deleted. |
| Delete | Deletes the account, the profile and the photo. It cannot be undone. Other images that the user uploaded stay in the media service, because pages of the website can use them. |

- You cannot do any of this to your own account, so the admin who acts always remains.
- The preview has its own accounts, so nothing that you do on its admin page changes a user of the website.
- If a deletion fails halfway, the user stays in the list as blocked. Delete the user again. If it keeps failing, a table of the website probably still refers to the user: the release output has the cause.
- An admin who had the agent or the preview open when you blocked them can keep that open connection until it closes, because Traefik checks the session when a connection starts. To end it at once, stop the agent from the panel.

A website created from an older image does not have these actions, because an image update does not change its code. The auth server supports them for every website, so you can ask the agent to add them, as [Updating the website](#updating-the-website-from-the-template) explains.

## Deploy mode

The bar at the top of every page of the panel shows the current deploy mode as a chip: yellow with a warning sign for `auto`, green for `approve`. The chip opens a menu with the control to change the mode.

- `auto`: `obrador deploy` publishes at once.
- `approve`: `obrador deploy` records a request. An admin reads the diff on the Approvals page and approves or rejects the request.

The diff compares the request with the live version. If the agent rewrote the history of `main` after a deploy in `auto` mode, the deployer can lack the commit of the live version. The page then says so and shows every file of the new version.

A change of mode applies to the next deploy request, without a restart. Switching to `auto` publishes nothing by itself: requests that were already waiting still need an approval or a rejection.

When a release goes live, the requests made before its own disappear from the Approvals page, because approving one of them would take the website back to older code. To go back to an older version, use a rollback.

`DEPLOY_MODE` only sets the mode of a new installation. After the first change in the panel, the stored choice applies, even when the variable has a different value. The agent has no command to change the mode.

## App variables

Keys that the app needs, such as third-party API keys, are managed on the Variables page, with one value for production and one for development.

- The agent can read development values and the names of production variables, but never production values.
- A production variable takes effect when a release starts: at the next deploy, at a rollback, or when you restart the active release. A change to a development variable restarts the preview at once, if it is running.
- If the app declares a variable as required in `src/env.ts` and the variable has no production value, the next deploy stops before the build, with a message that names the variable.

## Backups

| Backup | When | Where | Kept |
| --- | --- | --- | --- |
| Before a migration | Before each deploy that has pending migrations | `/data/backups/pre-<release>.db.gz` | As long as its release is kept (`RELEASES_KEEP`) |
| Daily | Once a day: the production app database, the auth database and the production image index (`media.db`) | `/data/backups/daily/app_prod-<date>.db.gz`, `/data/backups/daily/auth-<date>.db.gz`, `/data/backups/daily/media_prod-<date>.db.gz` | The newest 7 of each database |
| Before a restore | When you restore a backup: the production app database as it was | `/data/backups/pre-restore-<time>.db.gz` | The newest 3 |

A backup is a gzip-compressed copy of the SQLite file. It is taken with `VACUUM INTO`, so it is consistent while the app is running. Backups are stored on the same volume as the databases. To survive the loss of the volume, copy `/data/backups` elsewhere or use your platform's volume backups.

If a daily backup fails, the others still run and the deployer tries again every hour. Until it succeeds, the Overview and Backups pages of the panel show which database has no backup and why.

### Restoring production

Use the Backups page. The deployer unpacks the backup and checks its integrity. It then stops every process of the app, backs up the current data, replaces the production database file and starts the release again. If a backup fails the check, the current data stays unchanged.

After a restore, the website no longer has what was written after the backup was taken. That data is in the `pre-restore` backup, which you can restore in the same way. If the current data cannot be backed up, for example because the file is damaged, the deployer keeps the file next to the database as `/data/db/prod/app.db.replaced`. The next restore that cannot back up the data overwrites that file.

A restore changes data, not code: if the current release needs a newer schema than the backup has, also roll back to the matching release.

The agent has no command to restore a backup.

### Restoring the auth database

The panel has no action for the auth database. To restore it:

1. Stop the appliance.
2. Unpack the daily backup over `/data/db/auth/auth.db`.
3. Remove `auth.db-wal` and `auth.db-shm` if they exist.
4. Make sure that the file is owned by `obrador` and has mode 0600.
5. Start the appliance again.

## Images

Uploaded images are stored in `/data/media/prod` (the website) and `/data/media/dev` (the preview). Each directory has its own `media.db` index.

Every image is public to view. Any signed-in user can upload images and manage their own uploads, and an admin can use and delete any image. A deleted image stops being served at once, and the media service removes its files at most 30 days later. Neither the panel nor the agent can restore a deleted image.

By default, a file can be up to 20 MB, and each user can store 200 MB of images (2 GB for an admin). The quota counts every stored file of an image: the cleaned original and its three resized copies. Deleted images do not count, but they stay on the disk until they are removed. So the media service keeps at most `MEDIA_USER_QUOTA_MB` of deleted images for each user, and removes the oldest ones before their 30 days end. The website and the preview each count the quota separately.

To change the limits, set `MEDIA_MAX_FILE_MB`, `MEDIA_USER_QUOTA_MB` and `MEDIA_ADMIN_QUOTA_MB` and restart the appliance. Each value must be a whole number of megabytes, at least 1. `MEDIA_MAX_FILE_MB` can be at most 1024. If a value is invalid, the media service does not start, and the container log names the variable. A new quota also applies to images that are already stored. If you lower a quota below what a user already stores, that user cannot upload until they delete enough images.

The media service processes one image at a time, because a large image can need close to 1 GB of memory. Other uploads wait their turn. Up to 16 uploads can wait or be processed at the same time, and up to 8 of them can come from one user. The next upload gets a `503`, and the service does not read its file.

An image can have up to 40 megapixels, or up to 16 for AVIF, which needs more memory. A JPEG can have up to 100 scans, because each scan makes the service process the whole image again. Cameras and image editors write about 10. The media service also refuses uploads with a `503` when the free space of the volume is less than 10% of its size, or less than 2 GB on a volume larger than 20 GB. The databases, the releases and the backups need that space.

`GET /_media/api/limits` returns the current file limit (`maxFileBytes`) and the largest number of pixels an image can have (`maxPixels`, which does not include the lower limit of AVIF). It needs no sign-in. The starting website uses it to check a file before uploading it. A website created from an older image can still check for 20 MB in its own code. If you raise `MEDIA_MAX_FILE_MB` for such a website, ask the agent to read the limit from this route.

The daily backup copies the production `media.db`, not the image files. To protect the images, copy `/data/media/prod` elsewhere or use your platform's volume backups.

## Cancelling a deploy

While a deploy or a rollback runs, the Overview page has a control to cancel it. Use it when a step does not end. The live version stays, unless the new one is already live. A restore cannot be cancelled.

A command that never ends is also stopped when it reaches its time limit, which is 30 minutes for most steps.

## Rolling back

`obrador rollback` from the agent, or the Overview page, sends traffic to the previous release. Pass a release id to choose another release that is still on disk. A rollback does not undo migrations, so every migration must keep the previous release working.

After a rollback, the newer releases that it left behind are not chosen again. For example, you go back from release B to release A and then publish release C. The next `obrador rollback` goes to A, because B is the release that you left. You can still choose B by its id. These releases are also the first ones that the deployer deletes when there are more than `RELEASES_KEEP`.

## Logs

| Log | Path | Read it with |
| --- | --- | --- |
| Deploy (build) | `/data/logs/deploys/<release>.log` | Panel, or `obrador logs --deploy [--release <id>]` |
| Release output | `/data/logs/releases/<release>.log` | Panel, or `obrador logs [--release <id>]` |
| Preview | `/data/logs/preview.log` | `obrador logs --preview` |
| Traefik, auth server, deployer, media service, T3 Code | Container output | `docker compose logs appliance` or the platform's log viewer |

When a log file reaches its size limit, it is rotated.

## Proxies in front of the appliance

The auth server limits the sign-in attempts of each client address. It reads the address from `X-Forwarded-For`, where each proxy adds the address that connected to it. The auth server starts at the end of that list and skips the addresses of trusted proxies. The first address that remains is the client.

By default, it trusts private, link-local and loopback addresses, from which the proxies of most platforms connect. Set `TRUSTED_PROXIES` in these cases:

- **A proxy connects from a public address**, such as a content delivery network. Without its address, all the clients that arrive through that proxy share one limit.
- **The clients have private addresses**, such as those of an office network. List only the addresses of the proxies. If there is no proxy, set `127.0.0.1`.

`TRUSTED_PROXIES` takes IP addresses and CIDR ranges, separated by commas. It replaces the default list, so include the private ranges that you still need. For example: `10.0.0.0/8,203.0.113.0/24`.

Some platforms connect from public addresses that they do not publish, but send the address of the client in a header of its own. For such a platform, set `CLIENT_IP_HEADER` to the name of that header, for example `X-Real-IP`. The auth server then reads that header instead of `X-Forwarded-For`. Use only a header that the platform overwrites when a client sends it.

The proxy in front must set `X-Forwarded-For` or add to it. If it forwards the header of the client without a change, a client can choose its own address and avoid the limit.

## Updating the appliance

GitHub Actions publishes the image to `ghcr.io/jcyamacho/obrador`. `latest` follows the main branch, and a version tag `vX.Y.Z` also publishes `X.Y.Z`, `X.Y` and `X`. Pin a version tag on a production installation, so that updates happen only when you choose. A new image updates Traefik, the auth server, the deployer, the media service and T3 Code. It does not change `/data`, so it does not update [the agent's provider](#the-agents-provider), such as Claude Code.

- The auth server and the media service apply the migrations of their own databases when they start.
- The seed app is copied only into a new installation. Later improvements to it reach an existing website only when you ask the agent for them, as the next section explains.
- On Railway, an image update is a redeploy of a service with a volume, so the installation is unavailable for a short time. Deploys made by the agent do not cause this. [Obrador on Railway](railway.md#updates-and-backups) explains how to update.

### Updating the website from the template

Your website started as a copy of the template that was in the image. A newer image contains a newer template, with fixes and features that your website does not have. After you update the image, ask the agent: "What is new in Obrador for this website?"

The agent finds what changed in the template and compares it with your website as it is today. It shows you what your website already has, what it lacks, and what it recommends. You choose what to add. The agent then adapts those changes to your website, keeps your own pages, design and data, and leaves the result in the preview. Nothing is published until you ask for it. If your website lacks a security fix, the agent offers to publish that one first.

Some changes can be checked only signed in. The agent does that with the [test accounts of the preview](#test-accounts). Never give it the password of an account of the website: the account of an admin also opens the panel.

The agent records in the website's repository what you reviewed. The next time, it offers only what is new since then and what you left for later.

A website made from an older image does not have the skill for this yet. The first time, ask the agent:

> Read `/opt/obrador/template/.agents/skills/update-from-template/SKILL.md` and follow it.

If the agent already added changes from the Obrador repository by hand, the first review covers them again, because nothing recorded them. Check that the agent lists them as already there.

## Downloading the code

Press "Download code" on the Overview page to get the website's code as a zip file. The name of the file has the name of the website, the date in UTC and the start of the commit, for example `my-site-2026-06-01-a1b2c3d4e5.zip`. The website's name comes from `SITE_NAME`, or from `APP_HOST` when `SITE_NAME` is not set or has no Latin letters or digits.

The zip has the files of the last commit of `main`, also when that commit is not published yet. It does not have:

- Changes that the agent has not committed.
- Files that git ignores, such as `node_modules`, build output and `.env` files.
- The git history.
- The databases, the uploaded images and the app variables. See [Backups](#backups) and [Images](#images) for the first two.

If the agent committed a secret by mistake, the zip has it too, so check the files before you share them.

You can download the code while a deploy runs or while the agent is stopped. If you stop the agent while the zip is being created, the download fails and the Overview page says so. Download it again.

## Off-machine copy of the code

Set `GIT_REMOTE_URL` to push every published release to the `main` branch of a remote repository. For an HTTPS remote that needs a token, also set `GIT_REMOTE_TOKEN`. The push starts when the release is live, and the deploy does not wait for it. The deploy log shows the result. A failed push does not fail the deploy.

## The live preview

Only an admin can open the preview host. If you are not signed in on the agent host, the preview sends you there to sign in, and then brings you back to the page.

You arrive at the previewed website signed out, as a visitor. Sign in on the website's own login page, with a test account, to see it as a user or as an admin. Signing in and out there does not affect your access to the preview or your session on the other hosts. When you sign out of the agent host, or are blocked, the preview closes too.

Images and email links of the preview open only in a browser that has access to the preview.

### Test accounts

The preview has its own accounts, and those of the website do not work there. Every installation has two: a normal user and an admin of the previewed website. They open nothing else: not the website, the agent or the panel.

- To see their emails and passwords, open the panel and select "Test accounts" on the preview's card ("Accounts" on a phone). The agent reads them with `obrador preview accounts`.
- If one stops working, for example because its password was changed, ask the agent to run `obrador preview reset-accounts`. That deletes every account of the preview and creates the two again with new passwords.
- Registration in the preview has its own switch, on the preview's admin page. It starts closed.
- Accounts of the preview are not in the backups.

An installation that shared the accounts with the preview gets the test accounts when it starts with the new image. Your account of the website then stops working in the preview. Example data that belonged to it stays under its old owner: ask the agent to move it to a test account or to create it again.

The preview does not run all the time. It starts when someone opens it, from the preview host or from the agent's browser, and that first page takes longer to load while the dev server starts. It stops when no connection to it has been open for 15 minutes. A browser tab that stays open on the preview keeps it running.

- `obrador status` and the panel show a stopped preview as `sleeping`. A sleeping preview is available: it starts when it is opened.
- The home page of the panel has a control to stop the preview. A stopped preview refuses connections, so a tab left open cannot keep it running. It stays stopped until you start it there again or until the agent runs `obrador preview restart`, also after the container restarts. `obrador status` and the panel show it as `stopped`.
- `PREVIEW_IDLE_MINUTES` sets the time in minutes. With `0` the preview runs all the time, which uses more memory and removes the wait.

## Taking the website offline

The home page of the panel has a control to take the website offline and to put it online again. Use it to close the website to visitors at once, for example because it shows something wrong.

- Visitors get a page that says that the site is closed, with the status `503`. The website's images are closed too. The change takes a few seconds.
- The website stays offline until you put it online in the panel, also after a deploy, a rollback, a restore or a restart of the container. The agent can publish meanwhile, and `obrador deploy` and `obrador status` tell it that the website is offline.
- The app keeps running. It keeps its memory, and its own background tasks can still change data. The panel, the agent and the preview keep working.
- A connection that was already open, such as a stream of events, can continue until it closes. To end it at once, restart the active release from the Variables page.
- The auth server still answers under `/_auth` on the website's host, so a person can still create an account while registration is open. To prevent that, close registration on the website's admin page before you take the website offline, because that page closes with the website.
- Browsers and content delivery networks can still show the pages and images that they stored before.
- Search engines can remove the pages of a website that answers `503` for many days.

## Stopping the agent

The agent holds memory while nobody uses it. The home page of the panel has a control to stop it and to start it again.

- Stopping ends every process of the agent: T3 Code, the tasks that the agent is running, its browser and the preview's dev server. A task that was running is interrupted. T3 Code keeps its projects, threads and messages on disk.
- While the agent is stopped, its host shows a page with a link to the panel. The panel, the website and the preview keep working. The preview starts again when someone opens it.
- The agent stays stopped until you start it in the panel, also after the container restarts. After a start, T3 Code takes a few seconds to answer.
- The panel refuses to stop the agent while a deploy, a rollback or a restore runs, because builds run as the agent's Unix user.

## The agent's provider

T3 Code works through a provider, such as Claude Code or Codex. The image contains no provider. Providers are installed in the agent's home, `/data/agent`, so they stay when you update the image.

- With `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN`, the appliance installs the latest version of Claude Code when the agent starts and Claude Code is missing. The agent does not answer until the installation ends. The website and the panel do not wait for it.
- Without them, nothing is installed. Choose a provider in T3 Code, install it and sign in to it.
- To update Claude Code, use the update button in the provider settings of T3 Code.

Older images contained Claude Code. After you update an installation from one of them, Claude Code is installed at the next start if one of the two variables is set. Otherwise, install it once from T3 Code. Your sign-in stays in the agent's home.

The installation of Claude Code needs outbound access to `claude.ai` and `downloads.claude.ai`, and about 512 MB of free memory.

## The agent's built-in browser

T3 Code runs its browser inside the appliance and streams it to the web interface. The agent opens the preview there at `http://localhost:5173`. That address skips the proxy, but the preview's dev server forwards `/_auth` and `/_media` itself, so sign-in, pages that need a session and image uploads work there.

This web mode has these known limits:

- **No annotation tools.** T3 Code offers "Annotate preview" (marking elements, regions and drawings to send to the chat) only when its desktop app loads the page in a local view. It hides the control for a tab that runs on the server and is streamed, and no setting turns it on. The desktop app would need `AGENT_GATE=pairing`, which removes the admin sign-in in front of the agent.
- **No Chrome sandbox.** See [security.md](security.md).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The app host says that the site is closed | An admin took the website offline. Put it online on the Overview page of the panel. |
| The app host shows the maintenance page | No release is healthy. Read the release log on the panel, then roll back or ask the agent to fix the app. The agent and the panel keep working. If the container log says that the production database is damaged, restore a backup: that also starts the release again. |
| The panel no longer lists the earlier versions, and the container log says that the release records could not be read | `/data/state/releases.json` was damaged, or a newer image wrote it. The deployer kept a copy next to it, whose name contains `unreadable`, and started new records. The website keeps its current version. Earlier versions cannot be chosen for a rollback, waiting requests are gone, and each deploy needs an approval until you change the deploy mode. |
| The container log says that git finds no commit in `/data/workspace` | The repository lost its `.git` folder, or its creation was interrupted. The files were not changed. Restore `.git` from a backup of the volume. Without one, ask the agent to create a repository with a branch `main` and to commit the files. The agent can then no longer update the website from the template by itself, because that needs the original first commit. |
| `obrador deploy` fails | `obrador logs --deploy` has the output of the failed step. Production is unchanged unless the failure was in the migration. |
| The agent host redirects to sign-in again and again | The hosts are not under `COOKIE_DOMAIN`, or the proxy in front does not send `X-Forwarded-Proto`. |
| The preview redirects again and again | The browser blocks cookies, or the agent and preview hosts do not use the same scheme and port. |
| The preview says that its accounts are damaged | The auth server could not load `/data/db/auth/preview.db`, and the container log has the reason. If the file is damaged, delete `preview.db`, `preview.db-wal` and `preview.db-shm` in `/data/db/auth` and restart the container. The auth server then creates new test accounts. |
| Sign-in fails for everyone with "Too many requests" | The auth server counts all clients as one address, because a proxy in front has a public address. Set [`TRUSTED_PROXIES` or `CLIENT_IP_HEADER`](#proxies-in-front-of-the-appliance). |
| Uploads fail with `503` | The volume is almost full, or too many uploads are in progress, in total or from one user. The answer and the container log say which. |
| A Claude credential is set, but T3 Code does not find Claude Code | The installation at the agent's start failed. The container log says so. Install it from the provider settings of T3 Code, or restart the container to try again. |
| The container exits at start | The init step failed, usually because a required variable is missing. The container log names the cause. |
| Requests fail with "database is locked" | A write held the database longer than the busy timeout. SQLite allows one writer at a time, so keep write transactions short. |
