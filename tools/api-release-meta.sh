#!/usr/bin/env bash
# Writes release-meta.json for a scry-api release.
#
# Usage: tools/api-release-meta.sh <jar> <checksums-file> <out-file> <repo>
set -euo pipefail

source "$(dirname "$0")/versions.sh"

if [[ $# -ne 4 ]]; then
    echo "Usage: $0 <jar> <checksums-file> <out-file> <repo>" >&2
    exit 1
fi

jar=$1
checksums=$2
out_file=$3
repo=$4

version=$(api_version)
tag=$(api_release_tag)
filename=$(basename "$jar")
published_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
size_bytes=$(wc -c < "$jar" | tr -d '[:space:]')
sha256=$(awk -v name="$filename" '$2 == name || $2 == "*" name { print $1; exit }' "$checksums")
signer_workflow="$repo/.github/workflows/release.yml"
verify_cmd="gh attestation verify $filename --repo $repo --signer-workflow $signer_workflow"

jq -n \
    --arg repo "$repo" \
    --arg version "$version" \
    --arg tag "$tag" \
    --arg published_at "$published_at" \
    --arg filename "$filename" \
    --arg url "https://github.com/$repo/releases/download/$tag/$filename" \
    --argjson size_bytes "$size_bytes" \
    --arg sha256 "$sha256" \
    --arg signer "$signer_workflow" \
    --arg verify_cmd "$verify_cmd" \
    '{
        schemaVersion: 1,
        id: "scry-api",
        name: "Scry API",
        summary: "API for other mods to put things on Scry maps.",
        repo: $repo,
        version: $version,
        tag: $tag,
        publishedAt: $published_at,
        license: "MPL-2.0",
        categories: ["library"],
        docsPath: "/scry/api/",
        artifacts: [
            {
                kind: "library",
                filename: $filename,
                url: $url,
                license: "MPL-2.0",
                sizeBytes: $size_bytes,
                hashes: (if $sha256 != "" then { sha256: $sha256 } else {} end),
                javaVersion: "21",
                maven: {
                    groupId: "dev.seeruk.scry",
                    artifactId: "scry-api",
                    version: $version,
                    repositoryUrl: "https://repo1.maven.org/maven2"
                },
                attestation: {
                    repo: $repo,
                    signerWorkflow: $signer,
                    subject: $filename,
                    verifyCommand: $verify_cmd
                }
            }
        ],
        dependencies: [],
        changelog: ""
    }' > "$out_file"
