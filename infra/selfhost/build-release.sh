#!/usr/bin/env bash
# Build the self-host release files (ADR-022 §1 B1):
#   kitbase-<v>-image-amd64.tar.gz, kitbase-<v>-install.tar.gz, SHA256SUMS
# Usage: infra/selfhost/build-release.sh <version> <output-dir>
# Releases are built from the tag v<version> only; KITBASE_ALLOW_UNTAGGED=1
# builds a test bundle from any commit (never hand it to a customer).
set -euo pipefail

version="${1:?usage: build-release.sh <version> <output-dir>}"
output="${2:?usage: build-release.sh <version> <output-dir>}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || {
  echo "version must look like 0.5.0" >&2
  exit 64
}
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
out="$(mkdir -p "$output" && cd "$output" && pwd)"
here="$root/infra/selfhost"
sha="$(git -C "$root" rev-parse HEAD)"

if [[ "${KITBASE_ALLOW_UNTAGGED:-}" != 1 ]]; then
  tag="$(git -C "$root" describe --exact-match --tags HEAD 2>/dev/null || true)"
  [[ "$tag" == "v$version" ]] || {
    echo "HEAD is not tagged v$version (set KITBASE_ALLOW_UNTAGGED=1 for a test bundle)" >&2
    exit 1
  }
  [[ -z "$(git -C "$root" status --porcelain)" ]] || {
    echo "working tree is not clean" >&2
    exit 1
  }
fi

image="kitbase:$version"
docker build --platform linux/amd64 -f "$here/Dockerfile" \
  --build-arg BUILD_SHA="$sha" -t "$image" "$root"

image_file="kitbase-$version-image-amd64.tar.gz"
docker save "$image" | gzip -9 >"$out/$image_file"

pinned() { sed -n "s/^[[:space:]]*image: \($1:[^[:space:]]*\)$/\1/p" "$here/compose.yaml"; }
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
bundle="$stage/kitbase-$version"
mkdir "$bundle"
cp "$here/compose.yaml" "$here/Caddyfile" "$here/kitbase.env.example" "$here/HUONG-DAN-CAI.md" "$bundle/"
install -m 755 "$here/kitbase" "$bundle/kitbase"
install -m 755 "$here/kitbase-backup.sh" "$bundle/kitbase-backup.sh"
install -m 755 "$here/kitbase-restore.sh" "$bundle/kitbase-restore.sh"
# release.json (ADR-023 §1): generated here, never written by hand.
# minUpgradeFrom is the release right before this one (ADR-023 §4):
# KITBASE_MIN_UPGRADE_FROM overrides it at build time; the default keeps the
# first self-host release, the oldest one an upgrade starts from.
# migrations, modules and kits come from `migrate list` inside the image; it
# needs no database. No new configuration variables in this release: config [].
min_upgrade_from="${KITBASE_MIN_UPGRADE_FROM:-0.5.0}"
listing="$(docker run --rm "$image" migrate list)"
RELEASE_VERSION="$version" \
RELEASE_BUILD="$sha" \
RELEASE_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
RELEASE_MIN_UPGRADE_FROM="$min_upgrade_from" \
RELEASE_KITBASE_IMAGE="$image@$(docker image inspect --format '{{.Id}}' "$image")" \
RELEASE_POSTGRES_IMAGE="$(pinned postgres)" \
RELEASE_CADDY_IMAGE="$(pinned caddy)" \
RELEASE_LISTING="$listing" \
node -e '
const listing = JSON.parse(process.env.RELEASE_LISTING);
const release = {
  version: process.env.RELEASE_VERSION,
  build: process.env.RELEASE_BUILD,
  date: process.env.RELEASE_DATE,
  minUpgradeFrom: process.env.RELEASE_MIN_UPGRADE_FROM,
  image: {
    kitbase: process.env.RELEASE_KITBASE_IMAGE,
    postgres: process.env.RELEASE_POSTGRES_IMAGE,
    caddy: process.env.RELEASE_CADDY_IMAGE,
  },
  migrations: listing.migrations,
  modules: listing.modules,
  kits: listing.kits,
  config: [],
};
process.stdout.write(`${JSON.stringify(release, null, 2)}\n`);
' >"$bundle/release.json"
install_file="kitbase-$version-install.tar.gz"
tar -C "$stage" -czf "$out/$install_file" "kitbase-$version"
sum() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
(cd "$out" && sum "$image_file" "$install_file" >SHA256SUMS)
echo "Release files in $out:"
(cd "$out" && ls -l "$image_file" "$install_file" SHA256SUMS)
