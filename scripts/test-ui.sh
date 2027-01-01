#!/bin/bash
# Only run the UI suite against a private, freshly generated library.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
work="$(mktemp -d)"
export LUMEN_HOME="$work/library"
cleanup() {
  if [[ -n "${server:-}" ]]; then kill "$server" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
node --check tests/reader-ui.js
python3 tests/books.py "$work/books"
python3 tests/illustrated.py "$work/illustrated.epub"
python3 tests/comics.py "$work"
cargo run --locked -p lumen-core --example seed -- "$work/books"/* "$work/illustrated.epub" "$work/sail.cbz" "$work/manga.epub"
PYTHONPATH=tests python3 -c 'from illustrated import illustration; import sys, pathlib; pathlib.Path(sys.argv[1]).write_bytes(illustration())' "$work/cover.png"
cargo run --locked -p lumen-core --bin lumen -- books update --book-id 6 --cover-path "$work/cover.png" --json
cargo build --locked -p lumen-reader
node_modules/.bin/vite --mode reader-test --host localhost &
server=$!
for _ in {1..80}; do
  kill -0 "$server"
  if curl -fsS http://localhost:1420/ 2>/dev/null | grep -q /tests/reader-ui.js; then
    echo "Keep the test window visible until the result appears. Close it to finish."
    target/debug/lumen-reader
    exit 0
  fi
  sleep .2
done
exit 1
