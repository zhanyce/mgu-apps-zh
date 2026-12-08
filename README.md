# MGU 中文应用源

面向 BMW iDrive 7 的免费 MGU Store 软件源。[应用目录](APPS.md)收录 77 款应用，其中 76 款可由 MGU Store 在车机上从源码构建。RAM 麦克风校准目前仅有历史安装包。

## 添加软件源

在 MGU Store 打开 **设置 → 添加软件源（Add source）**，输入以下 GitHub 分支地址。

```text
https://github.com/zhanyce/mgu-apps-zh/tree/main
```

选择应用后，商店会读取该应用的源码。需要 BMW `oap-sdk` 时，商店会使用车机已有的 SDK，再构建和安装。安装需要车机能够访问 GitHub。

部分应用依赖渲染器、Python、媒体后台等运行组件。商店里缺少依赖时，可用同一个入口添加配套运行组件源。

```text
https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/catalog.json
```

旧的 [catalog.json](https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/catalog.json) 继续提供已发布的版本，包含 RAM 麦克风校准。后续应用更新发布到 GitHub 源码源。

### Cockpit+ 全屏仪表地图

主源提供 Cockpit+ 驾驶舱增强和全屏地图配套组件。安装时还需要原项目发布的专用渲染器 `cluster-render 2.9.9` 和地图组件 `waze-on-cluster 2.9.6`。专用运行组件源适用于准备安装 Cockpit+ 的车辆。

```text
https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/cockpit-plus/catalog.json
```

专用组件与通用版本共用组件 ID。车机已安装渲染器或仪表地图时，安装前请核对商店显示的运行组件版本及来源。[Cockpit+ 上游说明](https://github.com/Hyperionism/idrive7-cockpit-plus)

## 兼容性

- 中文应用面向 ID7。MGU Store 本体沿用上游的 ID7 和 ID8 兼容范围。HUD、柴油颗粒捕集器、空气悬架等功能需要对应的车辆硬件。
- 同一应用沿用既有应用 ID。安装或更新前可在 MGU Store 中核对来源与版本。
- 浏览器和 Freedoom 首次构建需要下载原项目指定的文件，构建脚本会校验 SHA-256。部分后台服务及手机管理页沿用原项目语言。
- 源码清单、构建输出和 MGU Store 打包格式已在电脑上验证。车机安装、运行和车型适配待实车验证。

## 上游仓库与收录应用

下表列出本软件源从 25 个上游仓库收录的 76 款源码应用。应用说明和版本见 [应用目录](APPS.md)。

| 上游仓库 | 应用数 | 收录应用 |
| --- | ---: | --- |
| [alexp50/bmw-apps](https://github.com/alexp50/bmw-apps) | 16 | 驾驶辅助状态、氛围灯工作室、柴油颗粒捕集器、HUD 显示设置、仪表摄像头、绿灯提醒、车载热点、泊车距离、后排舒适控制、空气悬架、行程电脑、自动启停记录、车辆遥测、车辆健康、车载网络、xDrive 仪表 |
| [ALMSTRA/idv7lol](https://github.com/ALMSTRA/idv7lol) | 1 | idv7lol 仪表 |
| [arefahmad/idrive7-apps](https://github.com/arefahmad/idrive7-apps) | 6 | 养护记录、车载歌词、行车监测、预计到达时间、车机接口目录、轮胎设置 |
| [beele/eldrive](https://github.com/beele/eldrive) | 1 | elDrive 充电仪表 |
| [benspa900/mon-vitals-idrive7](https://github.com/benspa900/mon-vitals-idrive7) | 2 | Mon Vitals、F44 交通标志诊断 |
| [bimmer-lab/apps](https://github.com/bimmer-lab/apps) | 2 | 仪表主题、HUD 小组件 |
| [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) | 15 | 氛围灯设置、制动测试、车辆仪表、Freedoom、加速计时、故障码、虚拟马力机、eDrive 仪表、加速度仪、发动机配置、实时数据、换挡提示（Redline）、保养信息、暖机助手、ZF 8HP 变速箱 |
| [DimonPrograms/dimonprograms-apps](https://github.com/DimonPrograms/dimonprograms-apps) | 2 | 12 V 电池、赛道计圈 |
| [dzooky/bmrmodz](https://github.com/dzooky/bmrmodz) | 1 | 加油记录（[源码归档](sources/projects/dzooky--bmrmodz/)） |
| [eroobeeroo/idrive7-cluster-info](https://github.com/eroobeeroo/idrive7-cluster-info) | 3 | 仪表布局、仪表中央数据、仪表信息叠加 |
| [giuseppesalatino-boop/mgu-apps](https://github.com/giuseppesalatino-boop/mgu-apps) | 3 | 增压仪表、DPF 仪表、加减速计时 |
| [hexlay/idrive7-custom-apps](https://github.com/hexlay/idrive7-custom-apps) | 3 | M-Copilot、格鲁吉亚限速提示、Spotify Connect |
| [hexlay/idrive7-system-monitor](https://github.com/hexlay/idrive7-system-monitor) | 1 | 系统监视器 |
| [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) | 1 | Cockpit+ 驾驶舱增强 |
| [JustAnotherPU/mgu-apps](https://github.com/JustAnotherPU/mgu-apps) | 1 | 资源监视器 |
| [JustAnotherPU/ridetube](https://github.com/JustAnotherPU/ridetube) | 1 | RideTube |
| [mistergahan/mgu-backgammon](https://github.com/mistergahan/mgu-backgammon) | 1 | 西洋双陆棋 |
| [NamelsMissing/mgu-apps](https://github.com/NamelsMissing/mgu-apps) | 3 | 仪表歌词、G21 加热控制、GIF 首页组件 |
| [pinguinooo/idrive7-apps](https://github.com/pinguinooo/idrive7-apps) | 3 | M Track 仪表、换挡灯、动力仪表 |
| [pllanaio/mgu-browser](https://github.com/pllanaio/mgu-browser) | 1 | 车机浏览器 |
| [robertnisipeanu/mgu-store](https://github.com/robertnisipeanu/mgu-store) | 1 | MGU Store |
| [RubenRios/GearHUD](https://github.com/RubenRios/GearHUD) | 1 | HUD 挡位显示 |
| [suhailpatel/id7-apps](https://github.com/suhailpatel/id7-apps) | 1 | 胎压仪表 |
| [tjmodsss/tjm-apps](https://github.com/tjmodsss/tjm-apps) | 1 | 仪表导航卡片 |
| [Vizualyse/idrive-apps](https://github.com/Vizualyse/idrive-apps) | 5 | Vizualyse 投屏、Vizualyse Chromium、Vizualyse 仪表、Moonlight 串流、Steam 客户端 |

RAM 麦克风校准通过旧版软件源提供，安装包来自小白仓库。[历史安装包来源](https://github.com/JackieZ123430/MGU-CN-XIAOBAI/tree/32ac73b03aa86201083f188d619c9955f96a602d)

## 维护

| 路径 | 内容 |
| --- | --- |
| [mgu-repo.json](mgu-repo.json) | MGU Store 源码入口、构建方式和运行依赖 |
| [sources/projects/](sources/projects/) | 按原项目归档的源码，`SOURCE.json` 记录原项目提交和归档 SHA-256 |
| [sources/zh/](sources/zh/) | 共用简体中文词条和字库 |
| 各应用的 `store-source.json` 或 `mgu-app.json` | 源码版本、中文译文或车机链接所需的模块 |
| [runtime/catalog.json](runtime/catalog.json) | 配套运行组件的版本、下载地址和 SHA-256 |
| [data/source-exceptions.json](data/source-exceptions.json) | 仅提供历史安装包的应用及原因 |

更新应用时固定到原项目的完整 Git 提交，维护中文界面用词，并核对它需要的运行组件。应用使用独立的三段版本号。更新源码或译文时提高相应版本，再更新目录和检查清单。

在 `translations` 中维护固定词条，在 `displayTemplates` 中维护含读数的整句提示。同步应用时核对运行时文案和译文的数字占位符。Redline 的整句翻译调用位于 `main.js` 和 `shiftpages.js`。

```sh
python3 tools/build.py index
python3 tools/build.py check
python3 tools/check_source_repo.py
```

欢迎提交新应用和译文修订。新增应用请附原项目、源码许可证、适用的 iDrive 版本和所需的运行组件。反馈显示问题时，请注明应用 ID、版本、界面位置和车机型号。

## 来源与许可

应用从各原项目的源码构建，保留上游版权和许可证。已在原项目合入的社区译文与本仓库维护的译文一起使用。暖机助手和制动测试等历史安装包可追溯到小白仓库，该仓库也供历史来源核对。[小白仓库（MGU-CN-XIAOBAI）](https://github.com/JackieZ123430/MGU-CN-XIAOBAI)

本仓库原创的目录说明和构建工具采用 MIT 许可证。应用、字体和运行组件适用各自的许可证。公开源码包含构建所需的代码、配置和可分发资源。BMW 原厂 SDK 由车机提供。[构建工具许可证](LICENSE) · [上游许可证目录](licenses/)

Cockpit+ 源码保留 GPL-3.0 许可证。仪表布局、仪表中央数据和仪表信息叠加沿用上游的 PolyForm Noncommercial 1.0.0 许可证，供非商业使用，源码和安装包均保留上游许可及署名。[Cockpit+ 许可证](sources/projects/Hyperionism--idrive7-cockpit-plus/LICENSE) · [仪表应用许可证](sources/projects/eroobeeroo--idrive7-cluster-info/LICENSE)

Freedoom 使用的 WebAssembly 引擎及其构建脚本对应的源码随仓库提供。[Doom 引擎源码](sources/doomgeneric.tar.gz)
