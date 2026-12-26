#!/bin/sh
# Stops the services in the reverse order of their dependencies, and then the supervision tree.
# s6-svscan runs it when the container gets SIGTERM or SIGINT.

s6-rc -v 2 -b -d -a change
exec s6-svscanctl -t /run/service
