# 仪表地图组件 0.21.101

适用 iDrive 7，配合中文源「地图仪表盘显示」0.11.309，在百度地图巡航偏移时试用。选择单布局后，CarPlay 只收到原有的 1088×480 仪表地图区域。默认沿用上游多布局。适配范围见[开关与验证步骤](../../apps/robertn_waze_cluster/)。

## 从商店安装

停车后，在 MGU Store 的「已安装」中检查工具 `waze-on-cluster` 的来源。地图应用和工具可以来自不同的源。

- 组件来自 zhanyce 时，直接更新应用和工具。首次安装时，从中文源选择「地图仪表盘显示」，商店会一并安装所需的工具。
- 组件来自 Robert 时，商店会阻止同名组件跨源覆盖。先记录地图设置，移除「地图仪表盘显示」时，在关联工具中只选「仪表地图组件」或「Maps on cluster」对应的 `waze-on-cluster`。保留 `cluster-render`、徽标组件和换挡提示。然后从 zhanyce 中文源安装「地图仪表盘显示」，核对应用和组件的版本。
- 若商店提示其他应用仍需该工具，请保留原组件。地图的原有功能仍可使用，单布局开关会提示需要中文源组件。

安装组件后重启主机一次。之后切换布局只需断开并重新连接 CarPlay。

## 实现和测试

本组件基于 Robert Nisipeanu 的 [waze-on-cluster 0.21.1](https://github.com/robertnisipeanu/idrive-apps/tree/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/native/waze-on-cluster)，按 [GPL-3.0-or-later](files/LICENSE) 发布。2026-12-26 修改了布局配置及回归测试，见 [single-layout.patch](source/single-layout.patch)。上游源码归档、提交和原始发布包摘要见 [SOURCE.json](SOURCE.json)。保留了原始许可及[第三方声明](files/THIRD_PARTY_NOTICES)。

- `patchd.js` 仅在用户操作时写入布局目录旁的 `layouts.single`，将用户选择和当前布局分别返回给应用。
- `libwocpatch.so` 在支持 1088×480 的仪表上按选择使用既有单区域。当前连接继续使用已协商的画幅，断开后重新选择。缺少配置或配置格式异常时沿用多布局。
- 其他运行文件、服务和启动参数保持上游版本。组件不判断手机当前地图的名称，单布局会影响所有 CarPlay 地图。

在本目录运行 `sh source/verify.sh`。需要 Git、tar、xz 和 Docker。脚本在临时目录解包源码、应用补丁、构建并测试，最后逐字节核对两个修改过的运行文件。已有使用归档内 `native/cluster-render/docker/Dockerfile` 构建的镜像时，可用 `WOC_BUILD_IMAGE` 指定该镜像。
