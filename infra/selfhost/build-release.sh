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
# release.json (ADR-023 §1): generated here, never written by hand. The first
# self-host release is the oldest one an upgrade starts from.
cat >"$bundle/release.json" <<JSON
{
  "version": "$version",
  "build": "$sha",
  "date": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "minUpgradeFrom": "0.5.0",
  "image": {
    "kitbase": "$image@$(docker image inspect --format '{{.Id}}' "$image")",
    "postgres": "$(pinned postgres)",
    "caddy": "$(pinned caddy)"
  }
}
JSON
install_file="kitbase-$version-install.tar.gz"
tar -C "$stage" -czf "$out/$install_file" "kitbase-$version"
sum() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
(cd "$out" && sum "$image_file" "$install_file" >SHA256SUMS)
echo "Release files in $out:"
(cd "$out" && ls -l "$image_file" "$install_file" SHA256SUMS)
