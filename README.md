# BMW iDrive 7 中文应用源码合集

收录 BMW iDrive 7 的应用和小组件源码，维护简体中文译文与 MGU Store 构建配置。[应用目录](APPS.md)

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

## 添加软件源

在 MGU Store 打开 **设置 → 添加软件源（Add source）**，输入以下 GitHub 分支地址。

```text
https://github.com/zhanyce/mgu-apps-zh/tree/main
```

安装应用时，MGU Store 从 GitHub 获取对应的源码和构建配置，在车机上构建并安装。需要 BMW `oap-sdk` 的应用使用车机已有的 SDK。车机需能访问 GitHub。

应用 GPU 渲染器和旋钮输入组件由 GitHub 分支源提供。Python、媒体后台等运行组件通过配套组件源从原项目下载，可用同一个入口添加。

```text
https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/catalog.json
```

### Cockpit+ 全屏仪表地图

主源提供 Cockpit+ 驾驶舱增强和全屏地图配套组件。安装时还需要原项目发布的专用渲染器 `cluster-render 2.9.9` 和地图组件 `waze-on-cluster 2.9.7`。专用运行组件源适用于准备安装 Cockpit+ 的车辆。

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

下表按原项目列出 115 个上游仓库及 244 款源码应用。应用说明、版本和源码入口见 [应用目录](APPS.md)。

| 原仓库 | 应用数 | 收录应用 |
| --- | ---: | --- |
| [1031527554/id7HC](https://github.com/1031527554/id7HC) | 1 | HiCar 车机互联 |
| [88994/mgu-apps](https://github.com/88994/mgu-apps) | 1 | CarPlay 仪表投影 |
| [8g6487/mgu-apps](https://github.com/8g6487/mgu-apps) | 1 | 闪灯设置 |
| [acrgroupja/Idrive7-rel](https://github.com/acrgroupja/Idrive7-rel) | 1 | ACR 性能面板 |
| [ahmad-abuzeineh/x5-mgu-companion](https://github.com/ahmad-abuzeineh/x5-mgu-companion) | 2 | X5 驾驶与行程、X5 驾驶仪表 |
| [alexarghir98/AAR](https://github.com/alexarghir98/AAR) | 1 | AAR 仪表主题 |
| [alexp50/bmw-apps](https://github.com/alexp50/bmw-apps) | 18 | HUD 显示设置、xDrive 仪表、仪表摄像头、仪表灯光保持、后排舒适控制、柴油颗粒捕集器、氛围灯工作室、泊车距离、空气悬架、绿灯提醒、自动启停记录、行程电脑、车载热点、车载网络、车辆健康、车辆遥测、驾驶辅助状态、商店更新日志 |
| [alexpereap/pereaperformance-idrive7-apps](https://github.com/alexpereap/pereaperformance-idrive7-apps) | 2 | Perea 乙醇燃料数据、Perea 仪表主题 |
| [ALMSTRA/idv7lol](https://github.com/ALMSTRA/idv7lol) | 1 | idv7lol 仪表 |
| [Alvis1337/mgu-ethanol](https://github.com/Alvis1337/mgu-ethanol) | 1 | 乙醇含量监测 |
| [angel-detailing/idrive7-ru](https://github.com/angel-detailing/idrive7-ru) | 1 | 车机系统监测 |
| [arefahmad/idrive7-apps](https://github.com/arefahmad/idrive7-apps) | 11 | Aref 座舱氛围灯、Aref 抬头显示、Aref 行车总览、养护记录、应用管理器、行车监测、车机接口目录、车载歌词、轮胎设置、远程启动空调设置、预计到达时间 |
| [arwin-cc/mgu-apps](https://github.com/arwin-cc/mgu-apps) | 1 | OBD 诊断桥接 |
| [bcs-asia/app-store](https://github.com/bcs-asia/app-store) | 1 | BCS Asia 商店 |
| [beele/eldrive](https://github.com/beele/eldrive) | 1 | elDrive 充电仪表 |
| [benspa900/mon-vitals-idrive7](https://github.com/benspa900/mon-vitals-idrive7) | 2 | F44 交通标志诊断、Mon Vitals |
| [bigfu-99/bmw-hud-nav](https://github.com/bigfu-99/bmw-hud-nav) | 1 | BMW HUD 路线提示 |
| [bimmer-lab/apps](https://github.com/bimmer-lab/apps) | 2 | HUD 小组件、仪表主题 |
| [BMWEnthusiastUK/mgu-storage-monitor](https://github.com/BMWEnthusiastUK/mgu-storage-monitor) | 1 | MGU 存储查看器 |
| [bord-web/chepa-racing](https://github.com/bord-web/chepa-racing) | 1 | Chepa 赛道仪表 |
| [Brusk-eng/carplay-map-cluster](https://github.com/Brusk-eng/carplay-map-cluster) | 1 | CarPlay 仪表地图开关 |
| [c3ms3n/ix3](https://github.com/c3ms3n/ix3) | 1 | iX3 仪表主题 |
| [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) | 15 | eDrive 仪表、Freedoom、ZF 8HP 变速箱、保养信息、制动测试、加速度仪、加速计时、发动机配置、实时数据、换挡提示、故障码、暖机助手、氛围灯设置、虚拟马力机、车辆仪表 |
| [cbcharlie/park-to-play](https://github.com/cbcharlie/park-to-play) | 1 | Park To Play 驻车控制台 |
| [chriskilagmail/bmw-weather-idrive7](https://github.com/chriskilagmail/bmw-weather-idrive7) | 1 | 车机天气 |
| [Cloudys111/CLSTR](https://github.com/Cloudys111/CLSTR) | 1 | KurdBimmer 仪表主题 |
| [clucraft/halflife-idrive](https://github.com/clucraft/halflife-idrive) | 1 | Half-Life 驻车启动器 |
| [clucraft/swarm-idrive](https://github.com/clucraft/swarm-idrive) | 1 | Swarm Drive |
| [cruzen991/Cluster](https://github.com/cruzen991/Cluster) | 1 | ARC 经典仪表 |
| [Dante1243/dante-idrive-apps](https://github.com/Dante1243/dante-idrive-apps) | 1 | E85 燃料配比 |
| [DimonPrograms/dimonprograms-apps](https://github.com/DimonPrograms/dimonprograms-apps) | 15 | 12 V 电池、Dimon G 值仪表、Dimon ZF 8HP 数据、Dimon 保养信息、Dimon 制动测试、Dimon 加速计时、Dimon 发动机设置、Dimon 实时数据、Dimon 换挡提示、Dimon 故障码扫描、Dimon 暖机助手、Dimon 电驱数据、Dimon 虚拟马力机、Dimon 车辆仪表、赛道计圈 |
| [dmyat/smiley](https://github.com/dmyat/smiley) | 1 | Smiley 性能仪表 |
| [dorindumitras/mgu-widget-app](https://github.com/dorindumitras/mgu-widget-app) | 1 | MGU 首页应用入口 |
| [dzooky/bmrmodz](https://github.com/dzooky/bmrmodz) | 1 | 加油记录（[源码归档](sources/projects/dzooky--bmrmodz/)） |
| [efzer1337-VP/idrive7-cluster](https://github.com/efzer1337-VP/idrive7-cluster) | 1 | 仪表组件编辑器 |
| [ENJATZ/idrive7-apps](https://github.com/ENJATZ/idrive7-apps) | 1 | M Drive 驾驶面板 |
| [eroobeeroo/idrive7-cluster-info](https://github.com/eroobeeroo/idrive7-cluster-info) | 3 | 仪表中央数据、仪表信息叠加、仪表布局 |
| [Freeway6/BMWeDriveApps](https://github.com/Freeway6/BMWeDriveApps) | 4 | 电动车充电曲线、电动车能效助手、电池预调节状态、能量回收数据 |
| [giuseppesalatino-boop/mgu-apps](https://github.com/giuseppesalatino-boop/mgu-apps) | 3 | DPF 仪表、加减速计时、增压仪表 |
| [glnulled/bmw-apps](https://github.com/glnulled/bmw-apps) | 1 | 驾驶员配置管理 |
| [GothamMGU/gotham-community](https://github.com/GothamMGU/gotham-community) | 1 | Gotham 仪表 |
| [hexlay/idrive7-custom-apps](https://github.com/hexlay/idrive7-custom-apps) | 3 | M-Copilot、Spotify Connect、格鲁吉亚限速提示 |
| [hexlay/idrive7-system-monitor](https://github.com/hexlay/idrive7-system-monitor) | 1 | 系统监视器 |
| [hubertpacholek/Bmw-airplay](https://github.com/hubertpacholek/Bmw-airplay) | 1 | HP AirPlay |
| [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) | 1 | Cockpit+ 驾驶舱增强 |
| [iAbadia/idrive-games](https://github.com/iAbadia/idrive-games) | 1 | M Arcade 驻车游戏 |
| [inwoodharrison-cpu/Hazway-Cluster-](https://github.com/inwoodharrison-cpu/Hazway-Cluster-) | 2 | Hazway 仪表、Hazway 音乐 |
| [istt1899/bmw-kaluga-cameras](https://github.com/istt1899/bmw-kaluga-cameras) | 1 | 地区测速提示 |
| [italomoraes/zelador-carro](https://github.com/italomoraes/zelador-carro) | 1 | 仪表显示测试 |
| [ivanivanov23022005-pixel/mgu-drive](https://github.com/ivanivanov23022005-pixel/mgu-drive) | 1 | C365 驾驶仪表 |
| [james10424/idrive7-custom](https://github.com/james10424/idrive7-custom) | 1 | 自定义 HUD |
| [jmwhelan/Fitviewer](https://github.com/jmwhelan/Fitviewer) | 1 | Fit Viewer 行车录像 |
| [juaneteavilan-spec/track-day-mode](https://github.com/juaneteavilan-spec/track-day-mode) | 1 | M240i 赛道模式 |
| [JustAnotherPU/mgu-apps](https://github.com/JustAnotherPU/mgu-apps) | 1 | 资源监视器 |
| [JustAnotherPU/moonride](https://github.com/JustAnotherPU/moonride) | 1 | Moonride 游戏串流 |
| [JustAnotherPU/ridetube](https://github.com/JustAnotherPU/ridetube) | 1 | RideTube |
| [JustAnotherPU/ridewatch](https://github.com/JustAnotherPU/ridewatch) | 1 | RideWatch 摄像头 |
| [JustAnotherPU/waze-hud](https://github.com/JustAnotherPU/waze-hud) | 1 | JAP Waze 仪表版 |
| [JustG20/g20-sport-plus-cluster](https://github.com/JustG20/g20-sport-plus-cluster) | 1 | M340i 赛道仪表 |
| [KhiSpec/idrive7-apps](https://github.com/KhiSpec/idrive7-apps) | 3 | G’s Dash 多主题仪表、G’s Music 播放器、G’s TV 驻车播放器 |
| [kittu5523/id7-cluster](https://github.com/kittu5523/id7-cluster) | 1 | Kluster 飞行仪表主题 |
| [kokaonee/MGU-Apps](https://github.com/kokaonee/MGU-Apps) | 2 | 主动格栅控制、车机文件浏览器 |
| [leochao1212/eva-hud](https://github.com/leochao1212/eva-hud) | 1 | Shadow 仪表 |
| [leschi/mgu-media-client](https://github.com/leschi/mgu-media-client) | 1 | Jellyfin 媒体客户端 |
| [m1abramyan/m1cluster](https://github.com/m1abramyan/m1cluster) | 1 | Retro 复古仪表 |
| [M850i-amn/idrive7-apps](https://github.com/M850i-amn/idrive7-apps) | 2 | CarPlay HUD 歌词、转向侧向视图 |
| [marilykinson-glitch/mgu-tailscale-qr](https://github.com/marilykinson-glitch/mgu-tailscale-qr) | 1 | Tailscale 配对二维码 |
| [markoni1408/mgu-homeassistant](https://github.com/markoni1408/mgu-homeassistant) | 1 | Home Assistant 车机面板 |
| [mazzahaker/idrive8-features](https://github.com/mazzahaker/idrive8-features) | 1 | xDrive 模式管理 |
| [metil31/idrive-apps](https://github.com/metil31/idrive-apps) | 1 | 行车温度叠加 |
| [mistergahan/mgu-backgammon](https://github.com/mistergahan/mgu-backgammon) | 2 | 方块堆叠、西洋双陆棋 |
| [mlurker/bmw-idrive7-advokat](https://github.com/mlurker/bmw-idrive7-advokat) | 1 | Advokat 发动机设置 |
| [NamelsMissing/mgu-apps](https://github.com/NamelsMissing/mgu-apps) | 12 | G21 加热控制、G21 氛围灯、GIF 首页组件、MGU 视频中心、MGU 音频诊断、MGU 驻车游戏机、主动声浪、仪表歌词、外部灯光展示、自定义仪表、节能驾驶教练、音频均衡器 |
| [NamelsMissing/mgu-apps-beta](https://github.com/NamelsMissing/mgu-apps-beta) | 3 | Blitzer 状态、远程启动诊断、驻车小游戏 |
| [NamelsMissing/mgu-chatgpt-bridge](https://github.com/NamelsMissing/mgu-chatgpt-bridge) | 2 | MGU 分析助手入口、车辆数据总览 |
| [onurciner/bmw-id-cockpit-tube](https://github.com/onurciner/bmw-id-cockpit-tube) | 1 | CockpitTube |
| [onurciner/roi-cluster](https://github.com/onurciner/roi-cluster) | 1 | ROI 仪表主题 |
| [openringlabs/m-apps](https://github.com/openringlabs/m-apps) | 1 | 仪表挡位叠加 |
| [p0nyque/mgu-custom-obd-indicators](https://github.com/p0nyque/mgu-custom-obd-indicators) | 1 | F 系列仪表 |
| [Paget96/Paget96-Garage](https://github.com/Paget96/Paget96-Garage) | 9 | 车机健康面板（简中）、车机待机面板（简中）、车机抬头显示（简中）、车机排气状态（简中）、车机数据记录（简中）、车机灯光面板（简中）、车机电驱数据（简中）、车机路况面板（简中）、车机驻车视频（简中） |
| [PenguinDukeYDAuto/idrive7-EVAHUD](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD) | 1 | EVA 抬头显示 |
| [pinguinooo/idrive7-apps](https://github.com/pinguinooo/idrive7-apps) | 4 | Adam 车机日志、M Track 仪表、动力仪表、换挡灯 |
| [pllanaio/mgu-browser](https://github.com/pllanaio/mgu-browser) | 1 | 车机浏览器 |
| [Provenperformancesolutions/proven-apps](https://github.com/Provenperformancesolutions/proven-apps) | 4 | Proven 加速计时、Proven 实时仪表、Proven 暖机助手、Proven 漂移记录 |
| [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) | 1 | 地图仪表盘显示 |
| [robertnisipeanu/mgu-store](https://github.com/robertnisipeanu/mgu-store) | 1 | MGU Store |
| [romeoatoyandeveloper/sakura-cluster](https://github.com/romeoatoyandeveloper/sakura-cluster) | 1 | 驾驶模式显示 |
| [RubenRios/GearHUD](https://github.com/RubenRios/GearHUD) | 1 | HUD 挡位显示 |
| [samagotia/idrive7](https://github.com/samagotia/idrive7) | 1 | Samagotia 仪表主题 |
| [sargsyanvlad/ogni](https://github.com/sargsyanvlad/ogni) | 1 | Ogni 灯光 |
| [sas46/idrive7_dpf_app](https://github.com/sas46/idrive7_dpf_app) | 1 | 柴油颗粒捕集器监测 |
| [schnimo/qm-apps](https://github.com/schnimo/qm-apps) | 1 | QM Motorsport 赛道仪表 |
| [SleepyK911/RideBili](https://github.com/SleepyK911/RideBili) | 1 | RideBili |
| [snorkmitzumi/idrive-apps](https://github.com/snorkmitzumi/idrive-apps) | 1 | Cockpit 综合面板 |
| [solefir-org/penky_g20-mgu](https://github.com/solefir-org/penky_g20-mgu) | 1 | Penky G20 纸牌 |
| [StepwiseCord804/Idrive_7_new_apps](https://github.com/StepwiseCord804/Idrive_7_new_apps) | 4 | SWC 仪表、SWC 燃料数据、车机任务管理器、驻车卡拉 OK |
| [suhailpatel/id7-apps](https://github.com/suhailpatel/id7-apps) | 1 | 胎压仪表 |
| [SzymonStach19/eco-quest](https://github.com/SzymonStach19/eco-quest) | 1 | Eco Quest 节能驾驶 |
| [SzymonStach19/engine-gauges](https://github.com/SzymonStach19/engine-gauges) | 1 | SZS 发动机仪表 |
| [SzymonStach19/horology-cluster](https://github.com/SzymonStach19/horology-cluster) | 1 | Horology 腕表仪表 |
| [SzymonStach19/m-logo-overlay](https://github.com/SzymonStach19/m-logo-overlay) | 1 | SZS M 徽标 |
| [T3RRORTOAST/ambient-colorwheel](https://github.com/T3RRORTOAST/ambient-colorwheel) | 1 | 氛围灯调色盘 |
| [TheoneLT83/CarTube](https://github.com/TheoneLT83/CarTube) | 1 | CarTube 驻车视频 |
| [thexozzz/idrive7-apps](https://github.com/thexozzz/idrive7-apps) | 1 | G21 问候组件 |
| [tjmodsss/tjm-apps](https://github.com/tjmodsss/tjm-apps) | 5 | TJM E39 M5 仪表、TJM F30 仪表、TJM XtraBoost 监控、TJM 仪表主题、仪表导航卡片 |
| [trnaslan/flexfuel-idrive8](https://github.com/trnaslan/flexfuel-idrive8) | 1 | Flex Fuel 燃料数据 |
| [Vizualyse/idrive-apps](https://github.com/Vizualyse/idrive-apps) | 5 | Moonlight 串流、Steam 客户端、Vizualyse Chromium、Vizualyse 仪表、Vizualyse 投屏 |
| [VladislavPenchev/mgu-indicator-cinema](https://github.com/VladislavPenchev/mgu-indicator-cinema) | 1 | 指示灯动画 |
| [VladislavPenchev/mgu-light-inspector](https://github.com/VladislavPenchev/mgu-light-inspector) | 1 | 灯光模块诊断 |
| [vucko-adv/apps](https://github.com/vucko-adv/apps) | 2 | Blitzer 道路提醒、Zeiger 仪表主题 |
| [WoodyCode23/woody-apps](https://github.com/WoodyCode23/woody-apps) | 12 | Woody Link、Woody 只读诊断、Woody 开发 HUD、Woody 抬头显示、Woody 智能家居、Woody 暖机 HUD、Woody 氛围灯、Woody 行程记录、Woody 行车录像、Woody 起步计时、屏幕校准工具、输入事件查看器 |
| [yarfer2021-prog/mgu-apps](https://github.com/yarfer2021-prog/mgu-apps) | 2 | Active Sound Drive、仪表节日灯光 |
| [Yaz210g/nrp-idrive-apps](https://github.com/Yaz210g/nrp-idrive-apps) | 1 | NRP 发动机数据 |
| [ytx9i/over9-sport](https://github.com/ytx9i/over9-sport) | 3 | OVER 9 反应测试、OVER 9 放松场景、OVER 9 联系方式 |
| [Zakh294/bmw-sugar-apps](https://github.com/Zakh294/bmw-sugar-apps) | 2 | Samsung DeX 投屏、道路摄像头提醒 |

## 维护

| 路径 | 内容 |
| --- | --- |
| [mgu-repo.json](mgu-repo.json) | MGU Store 源码入口、构建方式和运行依赖 |
| [sources/projects/](sources/projects/) | 按原项目归档的源码，`SOURCE.json` 记录原项目提交和归档 SHA-256 |
| [sources/shared/](sources/shared/) | 按内容分组的构建工具、运行库、字体和中文诊断词库 |
| [sources/zh/](sources/zh/) | 共用简体中文词条和字库 |
| 各应用的 `store-source.json` 或 `mgu-app.json` | 源码版本、中文译文或车机链接所需的模块 |
| [runtime/catalog.json](runtime/catalog.json) | 上游发布的配套运行组件版本、下载地址和 SHA-256 |

更新应用时固定到原项目的完整 Git 提交，维护中文界面用词，并核对它需要的运行组件。应用使用独立的三段版本号。更新源码或译文时提高相应版本，再更新目录和检查清单。

在 `translations` 中维护固定词条，在 `displayTemplates` 中维护含读数的整句提示。同步应用时核对运行时文案和译文的数字占位符。Redline 的整句翻译调用位于 `main.js` 和 `shiftpages.js`。

```sh
python3 tools/build.py index
python3 tools/build.py check
python3 tools/check_source_repo.py
```

### 共享构建文件

MGU Store 按应用下载源码。每个应用的目录、构建脚本和 `build.shared` 合计最多 400 个文件，`mgu-repo.json` 最多 1 MiB。在临时目录中按这些路径准备构建输入，保留原项目的许可证、署名和版本记录。

1. 在 `store-source.json` 的 `sharedKit` 中列出应用使用的共享目录名，在 `mgu-repo.json` 的 `build.shared` 中按相同顺序加入对应的 `sources/shared/<目录名>`。构建脚本将这些文件复制到应用使用的 `kit` 目录后再应用译文。
2. 仅当整组文件的相对路径、内容和执行权限均相同时才复用。版本有差异时，把不同的文件留在项目目录或建立新的共享目录，移除冲突的引用。共享目录名取 `tools/check_source_repo.py` 中 `shared_kit_key` 计算的摘要。
3. 故障码应用共用一份 `diagnostic-full.zh-CN.json`。同步时只保留简体中文诊断词库，排除字体缓存、车机 SDK 和构建输出。
4. 运行上述检查，再构建所有受影响的应用。只调整源码存放位置时，解包比较文件内容和权限，结果一致时保留应用版本。

欢迎提交新应用和译文修订。新增应用请注明原仓库地址、源码许可证、适用的 iDrive 版本和所需的运行组件。反馈显示问题时，请注明应用 ID、版本、界面位置和车机型号。

## 来源与许可

早期合集的部分安装包来自小白仓库。该仓库现作为历史参考。[小白仓库](https://github.com/JackieZ123430/MGU-CN-XIAOBAI)

各应用的源码保留原项目的版权声明、许可证与署名，简体中文译文随源码维护。应用、字体和运行组件适用各自的许可证。本仓库原创的目录说明和构建工具采用 MIT 许可证。[构建工具许可证](LICENSE) · [上游许可证目录](licenses/)

Cockpit+ 源码采用 GPL-3.0 许可证。仪表布局、仪表中央数据和仪表信息叠加采用上游的 PolyForm Noncommercial 1.0.0 许可证，供非商业使用。[Cockpit+ 许可证](sources/projects/Hyperionism--idrive7-cockpit-plus/LICENSE) · [仪表应用许可证](sources/projects/eroobeeroo--idrive7-cluster-info/LICENSE)

Freedoom 使用的 WebAssembly 引擎及其构建脚本对应的源码随仓库提供。[Doom 引擎源码](sources/doomgeneric.tar.gz)
