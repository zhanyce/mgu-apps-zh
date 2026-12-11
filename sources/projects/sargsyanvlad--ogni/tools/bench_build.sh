#!/bin/sh
# bench_build.sh <dir>: builds Ogni with the kit's build.py in a throwaway copy at <dir>, with a stub oap-sdk that only
# lets the build run (BMW's SDK is never in this repository). The package it makes is for the bench and the previews
# only: never install it (the Store builds the real one on the head unit with the unit's own SDK).
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DIR=${1:?usage: bench_build.sh <dir>}
rm -rf "$DIR"; mkdir -p "$DIR/oap-sdk"
cp -R "$ROOT/apps" "$ROOT/kit" "$DIR/"
printf "'use strict';\n// BENCH STUB: stands in for BMW's oap-sdk in a throwaway build only. Never ship.\nthrow new Error('BENCH_STUB oap-sdk');\n" > "$DIR/oap-sdk/index.js"
echo '{"name":"oap-sdk","version":"0.0.0-bench-stub","main":"index.js"}' > "$DIR/oap-sdk/package.json"
cd "$DIR" && python3 -I kit/tools/build.py ogni
