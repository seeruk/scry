#!/usr/bin/env bash
# Prints the notes for the release of Scry's version: its section of CHANGELOG.md, and where to
# find how to check the release's files.
#
# Usage: tools/release-notes.sh
set -euo pipefail

source "$(dirname "$0")/versions.sh"

version=$(scry_version)
# The lines under the version's heading, up to the next one, without the blank lines at the start
notes=$(awk -v heading="## $version" '/^## / { listing = ($0 == heading); next } listing' "$changelog" \
    | sed '/./,$!d')
if [[ -z $notes ]]; then
    echo "CHANGELOG.md has no changes for $version" >&2
    exit 1
fi

cat <<NOTES
$notes

---

To check that these files and the container image were built from this release's tag, see
[Checking a release](https://github.com/seeruk/scry#checking-a-release).
NOTES
