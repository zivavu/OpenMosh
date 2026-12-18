#!/bin/sh
# Vercel's ignoreCommand: exit 0 skips the build, 1 builds.
# Skips only when every file changed since the branch's last deploy is under android/;
# anything unsure (a first deploy, a base outside the shallow clone) builds.
head="${1:-HEAD}"
base="$VERCEL_GIT_PREVIOUS_SHA"
[ -n "$base" ] || exit 1
git cat-file -e "$base^{commit}" 2>/dev/null || exit 1
changed=$(git diff --name-only "$base" "$head") || exit 1
[ -n "$changed" ] || exit 1
echo "$changed" | grep -qv '^android/' && exit 1
echo "Only android/ changed since $base; skipping the web build."
exit 0
