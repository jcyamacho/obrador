# Operations

Day-to-day tasks for whoever runs an Obrador installation. Most of them happen in the panel at `https://<AGENT_HOST>/_obrador/`, which requires an admin sign-in.

## The panel

| Page | What it does |
| --- | --- |
| Releases | Lists releases with their state, marks the active one, rolls back, restarts the active release |
| Logs | Build log of each deploy and output of each release |
| Approvals | In `approve` mode: shows the diff of each requested deploy and approves or rejects it |
| Variables | App variables for production and development. Production values are write-only. |
| Backups | Lists database backups and restores one |
| Link this browser | Creates a one-time T3 Code pairing link for the current browser |

## First start

1. The init step creates the directories, generates the auth secret in `/data/secrets`, and creates the workspace from the seed app.
2. The deployer starts the seed release built into the image, so the app answers at once.
3. Sign in on the agent host with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. You are sent to change the password before anything else.
4. Open the panel and press "Link this browser", then follow the link to pair with T3 Code. The app's repository, `/data/workspace`, is registered as a project on the first start. If it is missing, add that directory as a project from T3 Code.

If the admin account is lost (for example, the last admin removed its own role), restart the appliance: when no admin exists, the account for `ADMIN_EMAIL` becomes admin again with the password from `ADMIN_PASSWORD`, and must change it at the next sign-in.

## Deploy mode

The panel shows the current deploy mode and a control to change it.

- `auto`: `obrador deploy` publishes at once.
- `approve`: `obrador deploy` records a request, and an admin approves or rejects it on the Approvals page after reading the diff.

The change applies to the next deploy request, without a restart. Switching to `auto` publishes nothing by itself: requests that were waiting still need an approval or a rejection.

`DEPLOY_MODE` only sets the mode of a new installation. After the first change in the panel, the stored choice wins, also when the variable says otherwise. The agent has no command to change the mode.

## App variables

Keys the app needs, such as third-party API keys, are managed on the Variables page with one value for production and one for development.

- The agent can read development values and the names of production variables, never production values.
- A production variable takes effect when a release starts: at the next deploy, rollback or restart of the active release. A development variable restarts the preview at once.
- A variable that the app declares as required in `src/env.ts` and that has no production value stops the next deploy before the build, with a message that names it.

## Backups

| Backup | When | Where | Kept |
| --- | --- | --- | --- |
| Before a migration | Before each deploy that has pending migrations | `/data/backups/pre-<release>.db.gz` | As long as its release is kept (`RELEASES_KEEP`) |
| Daily | Once a day, the production and auth databases | `/data/backups/daily/app_prod-<date>.db.gz`, `/data/backups/daily/auth-<date>.db.gz` | 7 days |

A backup is a gzip-compressed copy of the SQLite file, taken with `VACUUM INTO` so it is consistent while the app is running. Backups live on the same volume as the databases: copy `/data/backups` elsewhere, or use your platform's volume backups, to survive the loss of the volume.

### Restoring production

Use the Backups page. The deployer unpacks the backup, checks its integrity, stops the active release, replaces the production database file and starts the release again. A backup that fails the check leaves the current data untouched.

A restore loses everything written after the backup was taken. It changes data, not code: if the current release needs a newer schema than the backup has, roll back to the matching release as well.

The agent has no command to restore.

### Restoring the auth database

There is no panel action for the auth database. Stop the appliance, unpack the daily backup over `/data/db/auth/auth.db`, remove `auth.db-wal` and `auth.db-shm` if they exist, keep the file owned by `obrador` with mode 0600, and start the appliance again.

## Images

Uploaded images live in `/data/media/prod` (the website) and `/data/media/dev` (the preview), each with its own `media.db` index. Any signed-in user can upload, within a quota of 200 MB per user and 2 GB per admin; a file can be up to 20 MB. Every image is public to view; a user manages their own uploads, and an admin can use and delete any image. A deleted image stops being served at once and its files are removed after 30 days.

The daily backup copies the production `media.db`, not the image files. To protect the images, copy `/data/media/prod` elsewhere or use your platform's volume backups.

## Rolling back

`obrador rollback` from the agent, or the Releases page, points traffic at the previous release. Pass a release id to choose another one that is still on disk. A rollback does not undo migrations, which is why every migration must keep the previous release working.

## Logs

| Log | Path | Read it with |
| --- | --- | --- |
| Deploy (build) | `/data/logs/deploys/<release>.log` | Panel, or `obrador logs --deploy [--release <id>]` |
| Release output | `/data/logs/releases/<release>.log` | Panel, or `obrador logs [--release <id>]` |
| Preview | `/data/logs/preview.log` | `obrador logs --preview` |
| Traefik, auth server, deployer, T3 Code | Container output | `docker compose logs appliance` or the platform's log viewer |

Log files are rotated by size.

## Updating the appliance

The image is published to `ghcr.io/jcyamacho/obrador` by GitHub Actions: `latest` follows the main branch, and a version tag `vX.Y.Z` also publishes `X.Y.Z`, `X.Y` and `X`. Pin a version tag on a production installation so an update happens when you choose it. Pulling a new image updates Traefik, the auth server, the deployer, T3 Code and Claude Code. It does not touch `/data`.

- Migrations of the `auth` database are applied by the auth server when it starts.
- The seed app is copied only on a new installation. Later improvements to it do not reach existing installations, whose code has already diverged.
- On Railway, an image update is a redeploy of a service with a volume, so it has a short outage. Deploys made by the agent do not.

## Off-machine copy of the code

Set `GIT_REMOTE_URL` (and `GIT_REMOTE_TOKEN` for an HTTPS remote that needs one) to push every published release to `main` of a remote repository. A failed push is logged and does not fail the deploy.

## The agent's built-in browser

T3 Code runs its browser inside the appliance and streams it to the web interface. The agent opens the preview there at `http://localhost:5173`.

Known limits of this web mode:

- **No annotation tools.** T3 Code offers "Annotate preview" (marking elements, regions and drawings to send to the chat) only when its desktop app loads the page in a local view. It hides the control for a tab that runs on the server and is streamed, and no setting turns it on. Using the desktop app would need `AGENT_GATE=pairing`, which removes the admin sign-in in front of the agent.
- **No sign-in on `localhost:5173`.** That address skips the proxy, so `/_auth` is not served there. Public pages work; pages that need a session do not. Open the preview host in your own browser to review those.
- **No Chrome sandbox.** See [security.md](security.md).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The app host shows the maintenance page | No release is healthy. Read the release log on the panel; roll back or ask the agent to fix it. The agent and the panel keep working. |
| `obrador deploy` fails | `obrador logs --deploy` has the output of the failed step. Production is unchanged unless the failure was in the migration. |
| The agent host redirects to sign-in in a loop | The hosts are not under `COOKIE_DOMAIN`, or the proxy in front does not send `X-Forwarded-Proto`. |
| Sign-in fails for everyone behind a platform proxy | The auth server's rate limit may be counting all clients as one address. |
| The container exits at start | The init step failed, usually because a required variable is missing. The container log names the cause. |
| Requests fail with "database is locked" | A write held the database longer than the busy timeout. SQLite allows one writer at a time: keep write transactions short. |
