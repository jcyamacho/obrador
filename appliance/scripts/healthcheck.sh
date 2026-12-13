#!/bin/sh
# Container health: the proxy and the services of the stable plane answer.
# The app is left out on purpose: a broken app must not restart the appliance.
set -eu

curl --fail --silent --show-error --max-time 3 --output /dev/null "http://127.0.0.1:${PORT:-8080}/ping"
curl --fail --silent --show-error --max-time 3 --output /dev/null http://127.0.0.1:4100/_auth/healthz
curl --fail --silent --show-error --max-time 3 --output /dev/null http://127.0.0.1:4200/_obrador/healthz
curl --fail --silent --show-error --max-time 3 --output /dev/null http://127.0.0.1:4400/_media/healthz
