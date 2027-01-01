#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"
export MACOSX_DEPLOYMENT_TARGET=12.0
npm ci --no-audit --no-fund
python3 scripts/contracts.py
cargo test --workspace --locked
# Keep local source and dependency paths out of the distributed executables.
if [[ "$HOME" != *" "* ]]; then
  export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME=/home/builder"
fi
cargo build --locked --release -p lumen-core
python3 tests/protocol.py target/release
python3 tests/comics.py --check target/release/lumen
npm run tauri -- build --bundles app
mkdir -p release
app="release/Lumen Reader.app"
ditto "target/release/bundle/macos/Lumen Reader.app" "$app"
codesign --force --sign - "$app"
codesign --verify --strict --deep "$app"
cp target/release/lumen target/release/lumen-mcp LICENSE release/
cp -R examples release/
mkdir -p release/docs release/core/src
ditto docs/screenshots release/docs/screenshots
cp core/src/tools.json release/core/src/
python3 scripts/notices.py >release/THIRD_PARTY_NOTICES.txt
for f in README.md AGENTS.md ARCHITECTURE.md CLI_REFERENCE.md MCP_REFERENCE.md; do
  if [ -f "$f" ]; then cp "$f" release/; fi
done
echo "Built $PWD/release"
