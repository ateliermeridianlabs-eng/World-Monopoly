#!/usr/bin/env bash
# Runs the TS engine and the Luau engine on the same seeds (bots only) and compares them.
# Usage: roblox/parity/run.sh [firstSeed=1] [count=200] [turnCap=400]
# Needs: node + npm deps (npx tsx), and a `luau` CLI binary. Set LUAU=/path/to/luau, or
# put luau on PATH, or let this script download the Linux release into roblox/.tools/.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FIRST="${1:-1}"
COUNT="${2:-200}"
CAP="${3:-400}"
OUT="${PARITY_OUT:-$(mktemp -d)}"
mkdir -p "$OUT"

LUAU="${LUAU:-$(command -v luau || true)}"
if [ -z "$LUAU" ]; then
  LUAU="$ROOT/roblox/.tools/luau"
  if [ ! -x "$LUAU" ]; then
    echo "Downloading luau CLI (Linux release from github.com/luau-lang/luau) into roblox/.tools/"
    mkdir -p "$ROOT/roblox/.tools"
    curl -sSfL -o "$ROOT/roblox/.tools/luau.zip" https://github.com/luau-lang/luau/releases/latest/download/luau-ubuntu.zip
    unzip -oq "$ROOT/roblox/.tools/luau.zip" luau -d "$ROOT/roblox/.tools"
    chmod +x "$LUAU"
    rm -f "$ROOT/roblox/.tools/luau.zip"
  fi
fi

cd "$ROOT"
data_hash() { cat data/board.json data/sections.json data/rules.json data/roles.json data/cards.json | sha256sum; }

# data/*.json may be edited while this runs; retry so both engines see the same files.
for attempt in 1 2 3; do
  before="$(data_hash)"
  npx tsx scripts/parity-dump.ts "$FIRST" "$COUNT" "$CAP" > "$OUT/ts.out"
  "$LUAU" -O2 --codegen roblox/parity/harness.luau -a "$FIRST" "$COUNT" "$CAP" \
    "$(cat data/board.json)" "$(cat data/sections.json)" "$(cat data/rules.json)" \
    "$(cat data/roles.json)" "$(cat data/cards.json)" > "$OUT/luau.out"
  after="$(data_hash)"
  [ "$before" = "$after" ] && break
  echo "data/*.json changed during the run (attempt $attempt), retrying"
  [ "$attempt" = 3 ] && { echo "data kept changing; results not comparable"; exit 2; }
done

echo "Outputs: $OUT/ts.out $OUT/luau.out"
node roblox/parity/compare.mjs "$OUT/ts.out" "$OUT/luau.out"
