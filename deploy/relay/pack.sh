#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: deploy/relay/pack.sh OUTPUT.tgz" >&2
  exit 2
fi

output=$1
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

(cd "$repo" && npm pack --workspace @tracker/relay --pack-destination "$stage" --silent >/dev/null)
tar -xzf "$stage"/tracker-relay-*.tgz -C "$stage"
mkdir -p "$stage/package/node_modules"

dependencies=$(node -e '
  const manifest = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  process.stdout.write(Object.keys(manifest.dependencies ?? {}).join("\n"));
' "$repo/packages/relay/package.json")

for dependency in $dependencies; do
  source_dir="$repo/node_modules/$dependency"
  if [ ! -f "$source_dir/package.json" ]; then
    echo "pack.sh: $dependency is not installed; run npm install first" >&2
    exit 1
  fi
  nested=$(node -e '
    const manifest = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    process.stdout.write(String(Object.keys(manifest.dependencies ?? {}).length));
  ' "$source_dir/package.json")
  if [ "$nested" != "0" ]; then
    echo "pack.sh: $dependency has dependencies of its own; pack them too before deploying" >&2
    exit 1
  fi
  mkdir -p "$(dirname "$stage/package/node_modules/$dependency")"
  cp -R "$source_dir" "$stage/package/node_modules/$dependency"
done

tar -czf "$output" -C "$stage/package" .
