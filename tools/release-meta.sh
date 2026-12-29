#!/usr/bin/env bash
# Writes release-meta.json for a Scry release, covering connector jars, scryd archives, and the
# container image.
#
# Usage: tools/release-meta.sh <release-dir> <formats-json> <notes-file> <out-file> <repo> [image-digest]
set -euo pipefail

source "$(dirname "$0")/versions.sh"

if [[ $# -lt 5 || $# -gt 6 ]]; then
    echo "Usage: $0 <release-dir> <formats-json> <notes-file> <out-file> <repo> [image-digest]" >&2
    exit 1
fi

release_dir=$1
formats_json=$2
notes_file=$3
out_file=$4
repo=$5
image_digest=${6:-}

version=$(scry_version)
api_ver=$(api_version)
tag=$(release_tag)
minor_version=${version%.*}
published_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
signer_workflow="$repo/.github/workflows/release.yml"
checksums="$release_dir/SHA256SUMS"
icons_config=$(cat "$(dirname "$0")/icons/icons.json")
changelog=$(cat "$notes_file")
icon_url="https://raw.githubusercontent.com/$repo/$tag/connector/fabric/src/main/resources/assets/scry/icon.png"

sha256_for() {
    awk -v name="$1" '$2 == name || $2 == "*" name { print $1; exit }' "$checksums"
}

artifacts_json='[]'

shopt -s nullglob
for jar in "$release_dir"/scry-fabric-*.jar; do
    filename=$(basename "$jar")
    mc_version=${filename#"scry-fabric-$version+"}
    mc_version=${mc_version%.jar}
    size_bytes=$(wc -c < "$jar" | tr -d '[:space:]')
    sha256=$(sha256_for "$filename")
    manifest=$(unzip -p "$jar" fabric.mod.json)
    verify_cmd="gh attestation verify $filename --repo $repo --signer-workflow $signer_workflow"

    artifacts_json=$(jq -n \
        --argjson artifacts "$artifacts_json" \
        --argjson manifest "$manifest" \
        --arg filename "$filename" \
        --arg url "https://github.com/$repo/releases/download/$tag/$filename" \
        --arg mc_version "$mc_version" \
        --argjson size_bytes "$size_bytes" \
        --arg sha256 "$sha256" \
        --arg repo "$repo" \
        --arg signer "$signer_workflow" \
        --arg verify_cmd "$verify_cmd" \
        '$artifacts + [{
            kind: "mod",
            filename: $filename,
            url: $url,
            license: $manifest.license,
            sizeBytes: $size_bytes,
            hashes: (if $sha256 != "" then { sha256: $sha256 } else {} end),
            mcVersions: [$mc_version],
            mcRange: $manifest.depends.minecraft,
            loaders: ["fabric"],
            javaVersion: ($manifest.depends.java // ">=25" | ltrimstr(">=")),
            attestation: {
                repo: $repo,
                signerWorkflow: $signer,
                subject: $filename,
                verifyCommand: $verify_cmd
            }
        }]')
done

for archive in "$release_dir"/scryd-*.tar.gz "$release_dir"/scryd-*.zip; do
    filename=$(basename "$archive")
    stem=${filename#"scryd-$version-"}
    stem=${stem%.tar.gz}
    stem=${stem%.zip}
    os=${stem%-*}
    arch=${stem#*-}
    size_bytes=$(wc -c < "$archive" | tr -d '[:space:]')
    sha256=$(sha256_for "$filename")
    verify_cmd="gh attestation verify $filename --repo $repo --signer-workflow $signer_workflow"

    artifacts_json=$(jq -n \
        --argjson artifacts "$artifacts_json" \
        --arg filename "$filename" \
        --arg url "https://github.com/$repo/releases/download/$tag/$filename" \
        --arg os "$os" \
        --arg arch "$arch" \
        --argjson size_bytes "$size_bytes" \
        --arg sha256 "$sha256" \
        --arg repo "$repo" \
        --arg signer "$signer_workflow" \
        --arg verify_cmd "$verify_cmd" \
        '$artifacts + [{
            kind: "server-binary",
            filename: $filename,
            url: $url,
            license: "AGPL-3.0",
            sizeBytes: $size_bytes,
            hashes: (if $sha256 != "" then { sha256: $sha256 } else {} end),
            platform: { os: $os, arch: $arch },
            attestation: {
                repo: $repo,
                signerWorkflow: $signer,
                subject: $filename,
                verifyCommand: $verify_cmd
            }
        }]')
done
shopt -u nullglob

image_ref="ghcr.io/$repo:$version"
image_subject="oci://$image_ref"
image_verify_cmd="gh attestation verify $image_subject --repo $repo --signer-workflow $signer_workflow"

artifacts_json=$(jq -n \
    --argjson artifacts "$artifacts_json" \
    --arg image_ref "$image_ref" \
    --arg image_subject "$image_subject" \
    --arg image "ghcr.io/$repo" \
    --arg digest "$image_digest" \
    --arg version "$version" \
    --arg minor "$minor_version" \
    --arg repo "$repo" \
    --arg signer "$signer_workflow" \
    --arg verify_cmd "$image_verify_cmd" \
    '$artifacts + [{
        kind: "container-image",
        filename: $image_ref,
        url: $image_subject,
        license: "AGPL-3.0",
        hashes: {},
        image: $image,
        tags: [$version, $minor, "latest"],
        platforms: ["linux/amd64", "linux/arm64"],
        attestation: {
            repo: $repo,
            signerWorkflow: $signer,
            subject: $image_subject,
            verifyCommand: $verify_cmd
        }
    } + (if $digest != "" then { digest: $digest } else {} end)]')

jq -n \
    --arg repo "$repo" \
    --arg version "$version" \
    --arg api_ver "$api_ver" \
    --arg tag "$tag" \
    --arg published_at "$published_at" \
    --arg icon_url "$icon_url" \
    --argjson icons_config "$icons_config" \
    --argjson formats "$formats_json" \
    --argjson artifacts "$artifacts_json" \
    --arg changelog "$changelog" \
    '{
        schemaVersion: 1,
        id: "scry",
        name: "Scry",
        summary: "Live web maps of your Minecraft server, drawn in the browser to look like the game.",
        repo: $repo,
        version: $version,
        tag: $tag,
        publishedAt: $published_at,
        license: "MPL-2.0 / AGPL-3.0",
        categories: ["adventure", "management", "utility"],
        sides: {
            server: "required",
            client: "none"
        },
        icon: {
            symbol: $icons_config.symbol,
            colour: $icons_config.colour,
            symbolColour: ($icons_config.symbolColour // "#ffffff")
        },
        iconUrl: $icon_url,
        docsPath: "/scry/",
        formats: $formats,
        artifacts: $artifacts,
        dependencies: [
            {
                source: "modrinth",
                slug: "fabric-api",
                name: "Fabric API",
                relation: "required",
                versionRange: "*",
                loaders: ["fabric"]
            },
            {
                source: "internal",
                id: "scry-api",
                relation: "embedded",
                versionRange: $api_ver
            }
        ],
        changelog: $changelog
    }' > "$out_file"
