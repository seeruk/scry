#!/usr/bin/env bash
# Bumps Scry's version in VERSION to the next major, minor, or patch version, as a -SNAPSHOT. It
# also starts an Unreleased section, saying there are no changes yet, at the top of CHANGELOG.md if
# it has none.
#
# A -SNAPSHOT is only moved up to that kind of version, so no version is skipped, e.g. "minor" makes
# 0.1.3-SNAPSHOT into 0.2.0-SNAPSHOT, but leaves 0.2.0-SNAPSHOT as it is.
#
# "release" drops the -SNAPSHOT instead, and names the Unreleased section after the version. Scry's
# connectors have the API in them, so they're only released with a version of the API that's
# released too.
#
# With --api, it bumps the API's version in connector/api/VERSION instead (see ADR 0019). The API
# has no changelog of its own, so CHANGELOG.md is left as it is.
#
# Usage: tools/bump-version.sh [--api] major|minor|patch|release
set -euo pipefail

source "$(dirname "$0")/versions.sh"

usage() {
    echo "Usage: $0 [--api] major|minor|patch|release" >&2
    exit 1
}

fail() {
    echo "$1" >&2
    exit 1
}

# Prints the version after the given one, for the given part (e.g. minor)
next_version() {
    local part=$1 current=$2
    if [[ ! $current =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(-SNAPSHOT)?$ ]]; then
        fail "Can't read the version: $current"
    fi
    local major=${BASH_REMATCH[1]}
    local minor=${BASH_REMATCH[2]}
    local patch=${BASH_REMATCH[3]}
    local snapshot=${BASH_REMATCH[4]}

    case $part in
        major)
            if [[ -z $snapshot || $minor -ne 0 || $patch -ne 0 ]]; then
                major=$((major + 1))
                minor=0
                patch=0
            fi
            echo "$major.$minor.$patch-SNAPSHOT"
            ;;
        minor)
            if [[ -z $snapshot || $patch -ne 0 ]]; then
                minor=$((minor + 1))
                patch=0
            fi
            echo "$major.$minor.$patch-SNAPSHOT"
            ;;
        patch)
            if [[ -z $snapshot ]]; then
                patch=$((patch + 1))
            fi
            echo "$major.$minor.$patch-SNAPSHOT"
            ;;
        release)
            echo "$major.$minor.$patch"
            ;;
    esac
}

# Starts an Unreleased section at the top of the changelog, if it has none
start_unreleased() {
    if [[ $(grep -m 1 '^## ' "$changelog" || true) == "## Unreleased" ]]; then
        return
    fi

    local section='## Unreleased\n\nNo changes yet.\n'
    local updated
    updated=$(awk -v section="$section" '
        !started && /^## / { print section; started = 1 }
        { print }
        END { if (!started) print "\n" section }
    ' "$changelog")
    printf '%s\n' "$updated" > "$changelog"
}

# Succeeds if the changelog's Unreleased section lists any changes
lists_unreleased() {
    local unreleased
    unreleased=$(awk '/^## / { listing = ($0 == "## Unreleased"); next } listing' "$changelog")
    [[ -n $(tr -d '[:space:]' <<< "$unreleased") && $unreleased != *"No changes yet."* ]]
}

# Names the changelog's Unreleased section after the version
name_unreleased() {
    local version=$1
    local updated
    updated=$(sed "s/^## Unreleased$/## $version/" "$changelog")
    printf '%s\n' "$updated" > "$changelog"
}

api=false
if [[ ${1:-} == --api ]]; then
    api=true
    shift
fi
[[ $# -eq 1 && $1 =~ ^(major|minor|patch|release)$ ]] || usage
part=$1

if [[ $api == true ]]; then
    file=$api_version_file
    current=$(api_version)
    tag=$(api_release_tag)
else
    file=$version_file
    current=$(scry_version)
    tag=$(release_tag)
fi

# Everything's checked before anything's changed, so a mistake leaves the files as they were
next=$(next_version "$part" "$current")
if [[ $part == release && $current != *-SNAPSHOT ]]; then
    fail "$current is already released"
fi
# A version moved past before it's released would never be released
if [[ $part != release && $current != *-SNAPSHOT ]] && ! tag_exists "$tag"; then
    fail "$current isn't released yet, so wait for its release, then run git fetch --tags"
fi
if [[ $api == false && $part == release ]]; then
    lists_unreleased || fail "CHANGELOG.md lists no unreleased changes"
    if [[ $(api_version) == *-SNAPSHOT ]]; then
        fail "The API is at $(api_version), so release it too, with tools/bump-version.sh --api release"
    fi
fi

if [[ $next == "$current" ]]; then
    echo "$current is already the next $part version"
    exit 0
fi

if [[ $api == false && $part == release ]]; then
    name_unreleased "$next"
elif [[ $api == false ]]; then
    start_unreleased
fi
echo "$next" > "$file"
echo "$current -> $next"
