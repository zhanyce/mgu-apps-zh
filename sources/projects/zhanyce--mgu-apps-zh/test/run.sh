#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
set -eu
project=$(cd "$(dirname "$0")/.." && pwd)
map=$(cd "$project/../robertnisipeanu--idrive-apps/apps/robertn_waze_cluster" && pwd)
docker run --rm --network none --cpus 4 -v "$project:/product:ro" -v "$map:/tmp/app:ro" \
    -w /work node:22-bookworm sh -ec '
    node /product/test/app.js
    node /product/test/layout.js
    src=/product/native/cluster-comfort-art/source
    echo "1c47a32ab95f0be39bfc0023e8fd15c804b9610c820c0cb01125320ce6909a68  $src/cluster-render-0.11.0.tar.xz" | sha256sum -c -
    tar xJf "$src/cluster-render-0.11.0.tar.xz"
    git apply "$src/comfort-art.patch"
    cd native/cluster-render
    make -s -j4 BUILD=build/linux CXXFLAGS="-std=c++14 -O1 -Wall -Wextra" build/linux/host/guide_host
    timeout 90 node /product/test/host.js
    '
