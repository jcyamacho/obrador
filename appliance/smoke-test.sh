#!/bin/sh
# Starts an image with an empty volume and waits until its services are healthy and the seed
# website answers. Then checks that nothing of the preview answers from outside without the pass.
# Usage: appliance/smoke-test.sh <image>
set -eu

image="$1"
timeout_seconds=240
app_host=app.example.test
preview_host=preview.example.test

container=$(docker run --detach --publish 127.0.0.1::8080 --health-interval 5s \
  --env APP_HOST="$app_host" \
  --env AGENT_HOST=agent.example.test \
  --env PREVIEW_HOST="$preview_host" \
  --env ADMIN_EMAIL=admin@example.test \
  --env ADMIN_PASSWORD=smoke-test-password \
  "$image")

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "The image did not start correctly. Its log:" >&2
    docker logs "$container" >&2 || true
  fi
  docker rm --force --volumes "$container" >/dev/null
  exit "$status"
}
trap cleanup EXIT

address=$(docker port "$container" 8080/tcp)
deadline=$(($(date +%s) + timeout_seconds))

healthy() {
  health=$(docker inspect --format '{{.State.Health.Status}}' "$container")
  [ "$health" = healthy ]
}

# The container's health leaves the website out, because a broken app must not restart the
# appliance.
website_answers() {
  curl --fail --silent --max-time 5 --output /dev/null --header "Host: $app_host" "http://$address/"
}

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

echo "The services are healthy and the website answers."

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
