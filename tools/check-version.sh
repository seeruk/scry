#!/usr/bin/env bash
# Checks that Scry is at a new version once its release no longer matches it, i.e. when the
# connector or the service has changed since its version was released. A released version is then
# only ever one build.
#
# Usage: tools/check-version.sh
set -euo pipefail

source "$(dirname "$0")/versions.sh"

tag=$(release_tag)
if ! tag_exists "$tag" || git -C "$root" diff --quiet "$tag" -- connector service; then
    exit 0
fi

echo "The connector or the service has changed since $tag, so Scry needs a new version (e.g. tools/bump-version.sh patch)" >&2
exit 1
