#!/bin/sh
# 在临时目录重建中文源组件，并核对即将打包的两个文件。
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -xJf source/idrive-1c96bd5e.tar.xz -C "$work"
git -C "$work" apply "$root/source/single-layout.patch"
image=${WOC_BUILD_IMAGE:-id7-woc-build}
if [ -z "${WOC_BUILD_IMAGE:-}" ]; then
    docker build --platform linux/amd64 -t "$image" "$work/native/cluster-render/docker"
fi
docker run --platform linux/amd64 --rm --network none -v "$work/native:/src" \
    -w /src/waze-on-cluster "$image" \
    sh -ec 'make -s -j4 build/target/libwocpatch.so test-preload-in-docker'
docker run --rm --network none -v "$work/native:/src:ro" \
    -w /src/waze-on-cluster node:22-bookworm \
    sh -ec 'for t in patchd_view patchd_layouts layouts; do node "patch/test/${t}_test.js"; done'
cmp "$work/native/waze-on-cluster/patch/patchd.js" files/patchd.js
cmp "$work/native/waze-on-cluster/build/target/libwocpatch.so" files/libwocpatch.so
echo '单布局回归测试通过，两个文件与待发布版本一致。'
