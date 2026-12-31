#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
mkdir "$staging/LumenReader"
for item in 'Lumen Reader.app' lumen lumen-mcp LICENSE THIRD_PARTY_NOTICES.txt README.md ARCHITECTURE.md CLI_REFERENCE.md MCP_REFERENCE.md AGENTS.md examples; do
  ditto "release/$item" "$staging/LumenReader/$item"
done
mkdir -p "$staging/LumenReader/docs" "$staging/LumenReader/core/src"
ditto docs/screenshots "$staging/LumenReader/docs/screenshots"
cp core/src/tools.json "$staging/LumenReader/core/src/"
name="LumenReader-macOS-$(uname -m).zip"
ditto -c -k --keepParent --norsrc "$staging/LumenReader" "$staging/$name"
mv "$staging/$name" release/
cd release
shasum -a 256 "$name" > SHA256SUMS
