#!/bin/sh
# Starts the supervision tree: this process becomes s6-svscan, and a child starts the services.
#
# The /init of s6-overlay refuses to run unless it is process 1, and platforms such as Railway
# start every container under an init of their own.
set -eu

PATH="/command:$PATH"
export PATH
scripts=/usr/local/lib/obrador
state=/run/s6
supervised=/run/service

# A restart of the container keeps /run.
rm -rf "$state" "$supervised" /run/s6-rc*
install -d -m 0755 "$state" "$supervised" "$supervised/.s6-svscan"
ln -s "$scripts/stop.sh" "$supervised/.s6-svscan/SIGTERM"
ln -s "$scripts/stop.sh" "$supervised/.s6-svscan/SIGINT"
ln -s "$scripts/finish.sh" "$supervised/.s6-svscan/finish"

# with-contenv reads the container environment from this directory. It holds secrets.
s6-dumpenv -m 0700 "$state/container_environment"

start_services() {
  until s6-svscanctl -n "$supervised" 2>/dev/null; do
    sleep 0.1
  done
  s6-rc-init -c /opt/obrador/s6-rc-compiled "$supervised" && s6-rc -v 2 -u change user
}

(
  if ! start_services; then
    echo "obrador: the services could not start. Stopping the container." >&2
    echo 1 >"$state/exit-code"
    "$scripts/stop.sh"
  fi
) &

# The services get their variables from with-contenv, so the tree itself starts without them.
exec env -i PATH="$PATH" s6-svscan "$supervised"
