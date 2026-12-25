#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
set -eu
tool=$(cd "$(dirname "$0")/.." && pwd)
app=$(cd "$tool/../../apps/robertn_waze_cluster" && pwd)
redline=${1:?请指定 redline@2.2.8.tgz 的路径}
test -f "$redline"
redline=$(cd "$(dirname "$redline")" && pwd)/$(basename "$redline")
docker run --rm --network none --cpus 4 -v "$tool:/tool:ro" -v "$app:/tmp/app:ro" \
    -v "$redline:/tmp/redline.tgz:ro" -w /work node:22-bookworm sh -ec '
    echo "cb978868fadd845af83a53cf2304cc8dace87ab02185e969345f42e84ec86c8a  /tmp/redline.tgz" | sha256sum -c -
    echo "1c47a32ab95f0be39bfc0023e8fd15c804b9610c820c0cb01125320ce6909a68  /tool/source/cluster-render-0.11.0.tar.xz" | sha256sum -c -
    mkdir /tmp/red
    tar xzf /tmp/redline.tgz -C /tmp/red package/javascript
    tar xJf /tool/source/cluster-render-0.11.0.tar.xz
    git apply /tool/source/guide-m3.patch
    cd native/cluster-render
    make -s -j4 BUILD=build/linux CXXFLAGS="-std=c++14 -O1 -Wall -Wextra" build/linux/host/guide_host
    node /tool/test/compare.js
    node /tool/test/hud_flow.js
    node /tool/test/transition.js
    '
