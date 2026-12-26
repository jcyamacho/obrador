#!/bin/sh
# s6-svscan becomes this script when it ends, and the container stops when the script exits.

# What the agent left running is not a service. It gets a moment to end by itself.
kill -s TERM -- -1 2>/dev/null && sleep 2

if [ -e /run/s6/exit-code ]; then
  exit 1
fi
