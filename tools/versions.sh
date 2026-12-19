# Functions for reading Scry's version and its release tag, to be sourced.

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
version_file="$root/VERSION"
changelog="$root/CHANGELOG.md"

# Prints Scry's version, e.g. 0.2.0-SNAPSHOT
scry_version() {
    tr -d '[:space:]' < "$version_file"
}

# Prints the tag Scry's version is released as, e.g. v0.2.0
release_tag() {
    echo "v$(scry_version)"
}

# Succeeds if the tag exists
tag_exists() {
    git -C "$root" rev-parse --quiet --verify "refs/tags/$1" > /dev/null
}
