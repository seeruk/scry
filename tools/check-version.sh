#!/usr/bin/env bash
# Checks that Scry is at a new version once its release no longer matches it, i.e. when the
# connector or the service has changed since its version was released, and the same for the API. A
# released version is then only ever one build.
#
# Usage: tools/check-version.sh
set -euo pipefail

source "$(dirname "$0")/versions.sh"

# Succeeds if the tag doesn't exist, or the paths haven't changed since it
unchanged_since() {
    local tag=$1
    shift
    ! tag_exists "$tag" || git -C "$root" diff --quiet "$tag" -- "$@"
}

failed=false
tag=$(release_tag)
if ! unchanged_since "$tag" connector service; then
    echo "The connector or the service has changed since $tag, so Scry needs a new version (e.g. tools/bump-version.sh patch)" >&2
    failed=true
fi
tag=$(api_release_tag)
if ! unchanged_since "$tag" connector/api; then
    echo "The API has changed since $tag, so it needs a new version (e.g. tools/bump-version.sh --api patch)" >&2
    failed=true
fi
[[ $failed == false ]]
