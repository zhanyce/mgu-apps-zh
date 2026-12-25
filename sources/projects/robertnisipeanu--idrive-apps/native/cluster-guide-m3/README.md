# ID7 的 M3 导航徽标实验工具

用于在 CarPlay 导航时显示顶部原厂 ///M3 贴图、保留右侧 BMW 音乐卡片，让换挡提示（Redline）继续显示 HUD 转向。0.1.1 配合地图 0.11.307 及以上版本可提前加载车标。切换时的实际空白时长需实车确认。

## 在车机上安装

请停车后操作。适用标准 ID7 仪表盘渲染器 `cluster-render` **0.11.0**。使用 Cockpit+ 专用渲染器或其他版本的车辆请跳过本实验。

1. 在 MGU Store 添加 [zhanyce/mgu-apps-zh 的发布版本](https://github.com/zhanyce/mgu-apps-zh/releases)，执行「设置 → 立即检查」。确认能看到下列应用和工具。
2. 如果已从 `robertnisipeanu/idrive-apps` 安装 Maps on cluster，先拍照记录设置，只对旧地图应用选择「移除」。保留原有来源、换挡提示、`waze-on-cluster` 和 `cluster-render`。已安装中文源地图的用户直接更新。
3. 从中文源安装或更新「地图仪表盘显示」至 **0.11.308**。保持百度地图的「CarPlay 仪表盘无图导航信息投屏」开启，在「地图仪表盘显示 → 常规」勾选「隐藏 BMW 转向提示」。
4. 勾选 **导航时显示 ///M3**，地图会通过商店按需安装或更新本工具至 **0.1.1**。安装完成后按提示重启主机一次。已运行 0.1.1 且原先选中「顶部保留原厂卡片」时，无需重复操作。
5. 用方向盘 BC 键选中原厂音乐卡片，先浏览地图，再开始导航。检查车标是否完整、切歌时封面和曲名是否更新、HUD 转向是否可见。结束导航后应只剩原车车标。

如果原厂卡片消失，请先确认勾选了「导航时显示 ///M3」并检查其他应用是否开启了全屏显示。如果只缺车标，请检查标准渲染器版本、工具是否已安装、安装后是否重启主机，以及手机无图投屏和车机隐藏转向提示两个开关。

## 停用实验

取消勾选「导航时显示 ///M3」即可停止补画。要恢复标准渲染器，在工具列表选择「M3 导航徽标实验工具 → 移除」并重启主机。保留共享的「仪表盘渲染器」。更换渲染器版本前请先移除实验工具。

## 工作方式

本工具是独立的可选组件 `cluster-guide-m3`。它通过 [MGU 部署工具的 dropins](https://github.com/robertnisipeanu/mgu-store/blob/23fb7c28fb5717b02326ab0ed5beb3bf633917ff/deploy/README.md#L602-L621) 调整 `cluster-render.service` 的启动命令。安装、移除时不主动重启服务。原有程序、配置、服务文件和套接字保持不变。

服务下次启动时，[选择程序](files/select.js) 检查车机代际、标准版版本、程序和配置摘要。在匹配的 ID7 上，实验程序接管同一个服务，为所有仪表和 HUD 客户端提供渲染。普通应用继续使用原来的接口。检查未通过时执行标准程序。不会同时启动两套渲染器。

标准版的 [0x203 全屏图层可能收起 0x200 原厂卡片](https://github.com/robertnisipeanu/idrive-apps/blob/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/native/cluster-render/README.md#L139-L145)。实验参考 [Cockpit+ 的原厂模式](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/9d4670ec7f360cd6225aeaa3619efda731510522/apps/id7_cockpit_plus/overlay_renderer.js#L1445-L1499)，由 BMW 管理右侧卡片。实验程序将原有单个导航占位场景 `0x010004f1` 扩为 1920 × 720，沿用 0x105 或 0x103 的选择逻辑。地图应用通过 `m3_guide` 发送 [198 × 88 原图](../../apps/robertn_waze_cluster/package/assets/NOTICE.md)，左上角为 (861, 52)。不申请全屏层，不读取音乐信息，不重绘卡片。

地图 0.11.307 及以上版本在手机地图可见时通过 `m3_guide_ready` 提前上传同一张贴图。渲染器只在已有转向场景处于前台时显示徽标，开始导航时无需等待 BMW 转向框在后台重新登记，结束导航时保留至该场景释放。车标不会申请或延长场景占用。告警和槽位锁优先，HUD 仍由 Redline 控制。已有的全屏应用仍可能影响原厂卡片。

## 在电脑上复核

在本目录使用 Docker、Git、xz 和 Node 22 镜像。测试读取仓库里的地图应用和指定版本的 Redline，在无网络容器中构建并运行渲染器、模拟显示后端和 CarPlay 路口事件。

```sh
curl -fL 'https://github.com/zhanyce/mgu-apps-zh/releases/download/packages-v20261225003955-14223421427458f5f2967fb16df8a5c9718a193e/redline@2.2.8.tgz' -o /tmp/redline@2.2.8.tgz
sh test/run.sh /tmp/redline@2.2.8.tgz
```

实验组应输出 `panel_requests=0 media_requests=0 lost=0`。对照组通过独立测试客户端申请全屏图层，模拟后端记录一次全屏请求和一次媒体卡片被收起。两个模拟路口分别为 354 米左转、180 米右转。可对现有的车机 `/run/cluster-render/status.txt` 副本执行 `python3 test/status.py 文件路径`，检查槽位和图层。状态文件无法确认音乐内容或实际裁切。

`transition.js` 每隔约 15 毫秒采样一次。`startGapMs` 从转向场景进入前台算到完整车标首次出现，`endGapMs` 表示结束导航后、该场景释放前车标提前消失的时间。两项都不包含仪表自身切换画面所需的时间。

## 重建实验程序

[上游源代码](https://github.com/robertnisipeanu/idrive-apps/tree/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/native/cluster-render)来自 `SOURCE.json` 记录的提交。源码归档、[中文源补丁](source/guide-m3.patch)和构建所需的 Makefile、Dockerfile 均在本目录提供。程序采用 [GPL-3.0-or-later](files/LICENSE)，第三方代码保留各自许可。

```sh
src=$(mktemp -d)
tar -xJf source/cluster-render-0.11.0.tar.xz -C "$src"
git -C "$src" init -q
git -C "$src" apply "$PWD/source/guide-m3.patch"
make -C "$src/native/cluster-render" target JOBS=4
for name in cluster-render cluster-render-idrive7; do
    cmp "files/$name" "$src/native/cluster-render/build/target/$name" || exit 1
done
```
