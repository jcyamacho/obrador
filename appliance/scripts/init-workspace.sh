#!/bin/sh
# Creates the app repository from the seed template. Runs as `agent`, only on a
# new installation.
set -eu

cp -a /opt/obrador/template/. /data/workspace/
cd /data/workspace

# Commands run by hand in the workspace read the dev environment from here.
ln -sfn /data/env/app.dev.env .env

if ! git config --global user.name >/dev/null; then
  git config --global user.name "Obrador Agent"
  git config --global user.email "agent@obrador.invalid"
fi

git init --quiet --initial-branch=main
git add --all
# The template's update-from-template skill finds the original template by this commit: the first
# one, with this subject and without other changes.
git commit --quiet --message "chore: start from the Obrador seed app"
