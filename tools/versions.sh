# Functions for reading the versions of Scry and its API, and their release tags, to be sourced.

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
version_file="$root/VERSION"
api_version_file="$root/connector/api/VERSION"
changelog="$root/CHANGELOG.md"

# Prints Scry's version, e.g. 0.2.0-SNAPSHOT
scry_version() {
    tr -d '[:space:]' < "$version_file"
}

# Prints the tag Scry's version is released as, e.g. v0.2.0
release_tag() {
    echo "v$(scry_version)"
}

# Prints the API's version, which is apart from Scry's (see ADR 0019), e.g. 0.1.0
api_version() {
    tr -d '[:space:]' < "$api_version_file"
}

# Prints the tag the API's version is released as, e.g. api-v0.1.0
api_release_tag() {
    echo "api-v$(api_version)"
}

# Succeeds if the tag exists
tag_exists() {
    git -C "$root" rev-parse --quiet --verify "refs/tags/$1" > /dev/null
}
