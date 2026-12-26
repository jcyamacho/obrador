#!/bin/sh
# Starts an image with an empty volume and waits until its services are healthy and the seed
# website answers. Then checks that the installation shows its name, that nothing of the preview
# answers from outside without the pass, and that a door, which is Caddy with railway/Caddyfile,
# leads to the installation. It starts the image twice, as process 1 and under another init.
# Usage: appliance/smoke-test.sh <image>
set -eu

image="$1"
timeout_seconds=240
app_host=app.example.test
preview_host=preview.example.test
site_name="Panadería Luna"

door_image=caddy:2-alpine
caddyfile=$(cat "$(dirname "$0")/../railway/Caddyfile")

network=$(docker network create "obrador-smoke-test-$$")
container=
door=

cleanup() {
  status=$?
  if [ "$status" -ne 0 ] && [ -n "$container" ]; then
    echo "The image did not start correctly. Its log:" >&2
    docker logs "$container" >&2 || true
    if [ -n "$door" ]; then
      echo "The log of the door:" >&2
      docker logs "$door" >&2 || true
    fi
  fi
  if [ -n "$container$door" ]; then
    docker rm --force --volumes $container $door >/dev/null
  fi
  docker network rm "$network" >/dev/null
  exit "$status"
}
trap cleanup EXIT

# Takes more options of `docker run`, and prints the id of the container.
start_installation() {
  docker run --detach --publish 127.0.0.1::8080 --health-interval 5s \
    --network "$network" --network-alias installation \
    --env APP_HOST="$app_host" \
    --env AGENT_HOST=agent.example.test \
    --env PREVIEW_HOST="$preview_host" \
    --env SITE_NAME="$site_name" \
    --env ADMIN_EMAIL=admin@example.test \
    --env ADMIN_PASSWORD=smoke-test-password \
    "$@" "$image"
}

healthy() {
  health=$(docker inspect --format '{{.State.Health.Status}}' "$container")
  [ "$health" = healthy ]
}

# The container's health leaves the website out, because a broken app must not restart the
# appliance.
website_answers() {
  curl --fail --silent --max-time 5 --output /dev/null --header "Host: $app_host" "http://$address/"
}

wait_until_ready() {
  deadline=$(($(date +%s) + timeout_seconds))
  until healthy && website_answers; do
    running=$(docker inspect --format '{{.State.Running}}' "$container")
    if [ "$running" != true ]; then
      echo "The container stopped." >&2
      exit 1
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      echo "Not ready after $timeout_seconds seconds. Container health: $health." >&2
      exit 1
    fi
    sleep 3
  done
}

container=$(start_installation)
address=$(docker port "$container" 8080/tcp)
wait_until_ready

echo "As process 1, the services are healthy and the website answers."

docker rm --force --volumes "$container" >/dev/null
container=

# Platforms such as Railway start every container under an init of their own. The checks that
# follow use this container.
container=$(start_installation --init)
address=$(docker port "$container" 8080/tcp)
wait_until_ready

echo "Under another init, the services are healthy and the website answers."

shows_the_name() {
  curl --fail --silent --max-time 10 --header "Host: $1" "http://$address$2" |
    grep --quiet --fixed-strings ">$site_name<"
}

if ! shows_the_name "$app_host" / || ! shows_the_name agent.example.test /_auth/login; then
  echo "The website or the sign-in page does not show the name in SITE_NAME." >&2
  exit 1
fi

echo "The website and the sign-in page show the name of the installation."

# Behind a platform's proxy a client can name the preview only in X-Forwarded-Host.
asks_for_the_pass() {
  location=$(curl --silent --max-time 10 --output /dev/null --write-out '%{redirect_url}' \
    --header "Host: $1" --header "X-Forwarded-Host: $preview_host" "http://$address$2")
  case "$location" in
    http://agent.example.test/_auth/preview/open*) return 0 ;;
    *) return 1 ;;
  esac
}

for host in "$preview_host" "$app_host"; do
  for path in /_auth/login /_auth/settings /_auth/api/admin/list-users /_media/api/images; do
    if ! asks_for_the_pass "$host" "$path"; then
      echo "The preview's $path answers without the pass on the host $host." >&2
      exit 1
    fi
  done
done

echo "The preview's accounts and images need the pass."

# A platform asks for the health with a host of its own.
if ! curl --fail --silent --max-time 5 --output /dev/null \
  --header "Host: healthcheck.example.test" "http://$address/_auth/healthz"; then
  echo "The health check of a platform does not answer." >&2
  exit 1
fi

# The start command and the variables of docs/railway.md.
door=$(docker run --detach --publish 127.0.0.1::8080 --network "$network" \
  --env OBRADOR_ADDRESS=installation:8080 --env CADDYFILE="$caddyfile" \
  --entrypoint /bin/sh "$door_image" \
  -c 'echo "$CADDYFILE" > /etc/caddy/Caddyfile && exec caddy run --config /etc/caddy/Caddyfile')
door_address=$(docker port "$door" 8080/tcp)

# The platform ends TLS before the door, so the door must pass on the scheme and the host. The
# retries give the door time to start.
door_location() {
  curl --fail --silent --max-time 10 --output /dev/null --write-out '%{redirect_url}' \
    --retry 10 --retry-delay 1 --retry-all-errors \
    --header "Host: $preview_host" --header "X-Forwarded-Proto: https" "http://$door_address/"
}

location=$(door_location)
case "$location" in
  https://agent.example.test/_auth/preview/open*) ;;
  *)
    echo "The door does not lead to the installation. It redirects to: '$location'." >&2
    exit 1
    ;;
esac

echo "A door leads to the installation."
