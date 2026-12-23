#!/bin/sh
# Records the template of the installed image as a commit on the branch `obrador-template`, which
# starts at the template this website was made from, and lists what changed since the last review.
# It changes neither `main` nor the working tree. Run it from the root of the website's repository.
# Usage: take-template.sh [<template directory>]
# Exits with code 3 when the repository did not start from the template. A shell uses code 2 itself,
# for example when it cannot open a script.
set -eu

template="${1:-/opt/obrador/template}"
branch=obrador-template
# The commit of the Obrador repository that the image was built from. A local build has none.
revision=$(cat "$(dirname "$template")/revision" 2>/dev/null || true)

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
    exit 3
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
  message="chore: take the Obrador template of the installed image"
  [ -z "$revision" ] || message=$(printf '%s\n\nObrador-Commit: %s' "$message" "$revision")
  commit=$(git commit-tree "$tree" -p "$branch" -m "$message")
  git update-ref "refs/heads/$branch" "$commit"
fi

reviewed=$(git merge-base main "$branch")
files=$(git -c core.quotePath=false diff --no-renames --name-status "$reviewed" "$branch")

# The list is also empty when an image brings back the template of the last review.
if [ -z "$files" ]; then
  echo "Every change of the template was already reviewed."
  exit 0
fi

# Prints the mode and the id of a file in a commit, or nothing when the commit does not have it.
version_of() {
  git ls-tree --full-tree "$1" -- "$2"
}

# Prints the group of a file that the template changed.
group_of() {
  in_main=$(version_of main "$1")
  in_template=$(version_of "$branch" "$1")

  if [ "$in_main" = "$in_template" ]; then
    echo same
    return
  fi

  # The website needs its own version of these, even when it never changed them: its lockfile and
  # migrations, a schema that can hold columns the template removed, and its name. A file that the
  # template removed can still be in use.
  case "$1" in
    bun.lock | drizzle/* | src/db/schema.ts | src/lib/site.ts) echo compare; return ;;
  esac

  if [ -n "$in_template" ] && [ "$in_main" = "$(version_of "$reviewed" "$1")" ]; then
    echo take
  else
    echo compare
  fi
}

groups=$(
  printf '%s\n' "$files" | while IFS="$(printf '\t')" read -r status path; do
    printf '%s\t%s  %s\n' "$(group_of "$path")" "$status" "$path"
  done
)

print_group() {
  members=$(printf '%s\n' "$groups" | sed -n "s/^$1$(printf '\t')/  /p")
  [ -n "$members" ] || return 0
  printf '%s (%s)\n%s\n\n' "$2" "$(printf '%s\n' "$members" | wc -l | tr -d ' ')" "$members"
}

if [ -n "$revision" ]; then
  echo "Commits of the installed template: https://github.com/jcyamacho/obrador/commits/$revision/template"
  reviewed_revision=$(git show --no-patch --format='%(trailers:key=Obrador-Commit,valueonly)' "$reviewed")
  [ -z "$reviewed_revision" ] || echo "The last review ended at commit $reviewed_revision."
  echo
fi

echo "Changed in the template since the last review. A: added, M: modified, D: removed."
echo
print_group compare "Compare by hand"
print_group take "The website does not have it or never changed it"
print_group same "Already the same in the website"
