#!/command/with-contenv sh
# Runs once per container start, as root, before any service.
set -eu

. /usr/local/lib/obrador/env.sh

for required in APP_HOST AGENT_HOST ADMIN_EMAIL ADMIN_PASSWORD; do
  eval "value=\${$required:-}"
  if [ -z "$value" ]; then
    echo "obrador: $required is required but not set." >&2
    exit 1
  fi
done

# with-contenv reads the container environment from this directory.
chmod 0700 /run/s6/container_environment

# The deployer replaces the /data/current link, so it owns the volume root.
install -d -o obrador -g obrador -m 0755 /data
install -d -o obrador -g obrador -m 0755 /data/releases /data/env
install -d -o obrador -g obrador -m 0700 /data/state /data/secrets /data/backups /data/logs /data/acme
install -d -o agent -g agent -m 0755 /data/agent /data/builds /data/workspace

# One directory per database, because SQLite also writes -wal and -shm files
# next to the database and so needs write access to the directory.
install -d -o root -g root -m 0755 /data/db
install -d -o obrador -g obrador -m 0700 /data/db/auth
install -d -o agent -g agent -m 0755 /data/db/dev
# setgid and group-writable: the release (`app`) and the deployer (`obrador`,
# a member of group `app`) both write the production database.
install -d -o app -g app -m 2770 /data/db/prod

# Uploaded images, one store for the website and one for the preview. Only the
# media service (`obrador`) reads or writes them; everyone else goes through HTTP.
install -d -o obrador -g obrador -m 0755 /data/media
install -d -o obrador -g obrador -m 0700 /data/media/prod /data/media/dev

# setgid, so the deployer socket is created with group `agent`.
install -d -o obrador -g agent -m 2750 /run/obrador
install -d -o obrador -g obrador -m 0755 /run/obrador/traefik /run/obrador/static
# The auth server's socket answers with the passwords of the preview's test accounts.
install -d -o obrador -g obrador -m 0700 /run/obrador/auth

(
  keep_env "$DEPLOYER_ENV"
  export HOME=/home/obrador USER=obrador
  cd /opt/obrador/services/deployer
  exec s6-setuidgid obrador bun src/bin/init.ts
)

if [ ! -d /data/workspace/.git ]; then
  (
    keep_env PATH TZ
    export HOME=/data/agent USER=agent
    exec s6-setuidgid agent /usr/local/lib/obrador/init-workspace.sh
  )
fi

# The scheme is known only when Traefik ends TLS itself; behind a platform
# proxy it is usually https, and on *.localhost it is http.
if [ "${TLS_MODE:-off}" = "acme" ]; then
  scheme="https://"
else
  scheme="http(s)://"
fi

{
  echo "obrador: start at the panel, which guides the first setup. This installation answers at"
  echo "  App      ${scheme}${APP_HOST}/"
  echo "  Agent    ${scheme}${AGENT_HOST}/"
  echo "  Panel    ${scheme}${AGENT_HOST}/_obrador/"
  if [ -n "${PREVIEW_HOST:-}" ]; then
    echo "  Preview  ${scheme}${PREVIEW_HOST}/"
  fi
}
