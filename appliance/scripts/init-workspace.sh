#!/bin/sh
# Creates the app repository from the seed template on a new installation. Runs as `agent` on every
# container start, before any service, and never writes over a workspace that has files.
set -eu

workspace=/data/workspace
# Exists while the repository is being created. No service starts before this script ends, so the
# files of an unfinished workspace all come from the template and can be written again.
unfinished="$HOME/.workspace-unfinished"

cd "$workspace"

if [ ! -e "$unfinished" ] && [ -n "$(ls -A)" ]; then
  if ! git rev-parse --quiet --verify HEAD >/dev/null 2>&1; then
    echo "obrador: $workspace has files, but git finds no commit there. The files were left as they are, and nothing can be published until the repository has its history again. See Troubleshooting in docs/operations.md." >&2
  fi
  exit 0
fi

touch "$unfinished"
rm -rf .git
cp -a /opt/obrador/template/. .

# Commands run by hand in the workspace read the dev environment from here.
ln -sfn /data/env/app.dev.env .env

if ! git config --global user.name >/dev/null; then
  git config --global user.name "Obrador Agent"
  git config --global user.email "agent@obrador.invalid"
fi

git init --quiet --initial-branch=main
git add --all
# The template's update-from-template skill finds the original template by this commit: the first
# one, with this subject and without other changes. The deployer compares the first approval with it.
git commit --quiet --message "chore: start from the Obrador seed app"
rm "$unfinished"
