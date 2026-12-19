#!/usr/bin/env bash
# Builds scryd with Scry's version, for each kind of machine it's released for, and packs each with
# the service's licence and default config, e.g. as scryd-0.1.0-linux-amd64.tar.gz, or as a .zip
# for Windows. Build the page first, as scryd has it built in.
#
# Usage: tools/build-scryd.sh <folder to put the archives in>
set -euo pipefail

source "$(dirname "$0")/versions.sh"

if [[ $# -ne 1 ]]; then
    echo "Usage: $0 <folder to put the archives in>" >&2
    exit 1
fi
if [[ ! -f $root/service/web/dist/index.html ]]; then
    echo "There's no page to build in, so build it first, in service/web/" >&2
    exit 1
fi

mkdir -p "$1"
out=$(cd "$1" && pwd)
version=$(scry_version)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for os in linux darwin windows; do
    for arch in amd64 arm64; do
        name="scryd-$version-$os-$arch"
        exe=scryd
        if [[ $os == windows ]]; then
            exe=scryd.exe
        fi

        mkdir "$work/$name"
        (
            cd "$root/service"
            CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath \
                -ldflags "-s -w -X main.version=$version" -o "$work/$name/$exe" ./cmd/scryd
        )
        cp "$root/service/LICENSE" "$root/service/config.dist.yml" "$work/$name/"

        if [[ $os == windows ]]; then
            (cd "$work" && zip -qr "$out/$name.zip" "$name")
        else
            tar -czf "$out/$name.tar.gz" -C "$work" "$name"
        fi
        echo "Built $name"
    done
done
