# 音乐封面背景渲染组件

从中文源安装[音乐封面背景](../../apps/zhanyce_comfort_art/README.md)时由 MGU Store 解析依赖。渲染组件使用原服务的用户和套接字，安装和移除都不会主动重启服务。

## 兼容范围

启动配置先运行 [select.js](files/select.js)，校验 ID7 环境、标准渲染器 0.11.0 的程序与配置、当前安装的文件摘要，以及可选的 M3 导航徽标组件版本。支持徽标组件 0.1.0 和 0.1.1。校验失败时优先使用原有的徽标组件，若其检查也未通过则启动标准版。安装本组件的主机在下次启动时使用共享渲染器，应用开关仅控制封面功能。

- 基于 [cluster-render 0.11.0](https://github.com/robertnisipeanu/idrive-apps/tree/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/native/cluster-render) 和中文源 [M3 导航徽标 0.1.1](https://github.com/zhanyce/mgu-apps-zh/tree/c35f64616ed0cd936ad85d3c085a424dd8f54cfa/sources/projects/robertnisipeanu--idrive-apps/native/cluster-guide-m3) 构建。源码归档和完整补丁见 [source](source/)。
- 仅接受应用 zhanyce_comfort_art 提交的固定 260 × 240 RGBA 纹理，在 1920 × 720 画面上从 (1180, 100) 开始显示为 520 × 480，整体不透明度上限为 46%。应用在小封面和进度条处留空，对文字和刻度区域降低不透明度。
- 复用 ID7 导航场景 0x010004f1。导航时可与车标同层显示，无导航时仅使用仪表明确报告为空闲且没有任何映射的 0x105 或 0x103。应用有封面但缺少可用位置时，每 5 秒主动读取槽位表。旧槽位停用后可选择另一个空闲槽位，切换不计入原厂转向框的抢占次数。封面不会接管 BMW 的转向框，不请求全屏 0x203、右侧原厂区域 0x200 或 HUD。原厂区域不在前台、运动布局 0x220 激活、列表或安全带提示出现时撤下背景。
- 驾驶模式以 FES 的 Comfort 状态为准，MDrive 的 SPORT 和 TRACK 提示也会停止显示。仪表槽位状态无法确认 OEM 最终的像素裁切和叠放顺序。不同固件能否显示完整背景需要实车复核。

## 在电脑上复核

从本目录运行以下命令。测试使用 Node 22 的 Linux 容器和模拟仪表。两个候选槽位均应通过，导航时应看到面板请求、媒体请求和原厂卡片丢失次数均为零。

```sh
sh ../../test/run.sh
```

本机安装 Docker、Git、xz 和 make 后，可按下列步骤重建 ID7 程序。最后两个 cmp 命令均应返回 0。

```sh
set -eu
src=$(mktemp -d)
tar -xJf source/cluster-render-0.11.0.tar.xz -C "$src"
git -C "$src" init -q
git -C "$src" apply "$PWD/source/comfort-art.patch"
make -C "$src/native/cluster-render" target JOBS=4
cmp "$src/native/cluster-render/build/target/cluster-render" files/cluster-render
cmp "$src/native/cluster-render/build/target/cluster-render-idrive7" files/cluster-render-idrive7
```
