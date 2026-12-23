#!/bin/sh
# Records the template of the installed image as a commit on the branch `obrador-template`, which
# starts at the template this website was made from. It changes neither `main` nor the working
# tree. Run it from the root of the website's repository.
# Usage: take-template.sh [<template directory>]
set -eu

template="${1:-/opt/obrador/template}"
branch=obrador-template

if [ ! -f "$template/package.json" ]; then
  echo "There is no template in $template." >&2
  exit 1
fi

git_dir=$(git rev-parse --absolute-git-dir)

if ! git show-ref --verify --quiet "refs/heads/$branch"; then
  first=$(git rev-list --max-parents=0 main)
  subject=$(git show --no-patch --format=%s "$first")
  if [ "$subject" != "chore: start from the Obrador seed app" ]; then
    echo "The first commit of main is not the Obrador template, so there is nothing to compare with." >&2
    exit 2
  fi
  git branch "$branch" "$first"
fi

# An index of its own leaves the staged changes of the website alone.
GIT_INDEX_FILE="$git_dir/$branch.index"
export GIT_INDEX_FILE
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
rm -f "$GIT_INDEX_FILE"

git --git-dir="$git_dir" --work-tree="$template" add --all
tree=$(git write-tree)

if [ "$tree" != "$(git rev-parse "$branch^{tree}")" ]; then
  commit=$(git commit-tree "$tree" -p "$branch" -m "chore: take the Obrador template of the installed image")
  git update-ref "refs/heads/$branch" "$commit"
fi

if git merge-base --is-ancestor "$branch" main; then
  echo "Every change of the template was already reviewed."
else
  git diff --stat "main...$branch"
fi
