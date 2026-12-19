#!/usr/bin/env bash
# Checks that none of the jars that the connector's build makes has any of Mojang's files in it
# (ADR 0002), including the jars inside them, e.g. the asset exporter in each connector. Build the
# connector first.
#
# Usage: tools/check-jars.sh
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
# Where the game's classes, assets, and data go in a jar
mojangs='^(net/minecraft/|com/mojang/|assets/minecraft/|data/minecraft/)'

nested=$(mktemp -d)
trap 'rm -rf "$nested"' EXIT

# check_jar fails if a jar, or any jar inside it, has any of Mojang's files. In what's printed, the
# jar is called name.
check_jar() {
    local jar=$1 name=$2
    local entries found inner copy failed=0
    entries=$(unzip -Z1 "$jar")
    found=$(grep -E "$mojangs" <<< "$entries" || true)
    if [[ -n $found ]]; then
        echo "$name has Mojang's files in it, e.g. $(head -1 <<< "$found")" >&2
        failed=1
    fi

    while IFS= read -r inner; do
        [[ -n $inner ]] || continue
        copy=$(mktemp "$nested/XXXXXX")
        unzip -p "$jar" "$inner" > "$copy"
        check_jar "$copy" "$name!/$inner" || failed=1
    done <<< "$(grep -E '\.jar$' <<< "$entries" || true)"
    return $failed
}

# Every game version's jars, and the API's, which is one jar for all of them
shopt -s nullglob
jars=("$root"/connector/*/versions/*/build/libs/*.jar "$root"/connector/api/build/libs/*.jar)
shopt -u nullglob
if [[ ${#jars[@]} -eq 0 ]]; then
    echo "There are no jars to check, so build the connector first" >&2
    exit 1
fi

failed=0
for jar in "${jars[@]}"; do
    check_jar "$jar" "${jar#"$root"/}" || failed=1
done
if [[ $failed == 0 ]]; then
    echo "Checked ${#jars[@]} jars, and none has any of Mojang's files in it"
fi
exit $failed
