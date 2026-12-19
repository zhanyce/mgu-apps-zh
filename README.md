# BMW iDrive 7 中文应用源码合集

**[最新版本与中文更新日志](https://github.com/zhanyce/mgu-apps-zh/releases/latest)** · [全部发布记录](https://github.com/zhanyce/mgu-apps-zh/releases)

收录 BMW iDrive 7 的应用和小组件源码，维护简体中文译文与 MGU Store 构建配置。[应用目录](APPS.md) · [上游仓库与收录应用](#上游仓库与收录应用)

> Based on Paget96 Garage by Danijel Markov (Paget96) - github.com/Paget96/Paget96-Garage

## 添加软件源

### 推荐使用 Releases

1. 停车后，在 MGU Store 的 **来源 → 添加来源** 中输入 `zhanyce/mgu-apps-zh`。如果出现选择框，选择 **发布版本（Releases）**。部分版本会直接添加并自动选择渠道。
2. 回到「来源」，确认有单独的 **zhanyce/mgu-apps-zh** 卡片，等它显示组件数。配套的 `runtime/catalog.json` 请保留。
3. 在「设置」中点「立即检查」，再到「已安装」查看可用更新。车机只下载选中的包和依赖，标为 `unit` 的应用在车机上构建。每个批次的新增应用、版本变化和中文说明见 [Releases](https://github.com/zhanyce/mgu-apps-zh/releases)。

### 只看到 28 个组件，或换挡提示没有更新

以 2026 年 12 月 19 日的目录为例，主源有 258 款应用和 27 个工具，共 285 个组件。以 `raw.githubusercontent.com` 开头、以 `/runtime/catalog.json` 结尾的卡片只提供 28 个运行组件。移除主源后，已安装应用仍会显示原仓库名，但商店无法从该仓库检查更新。

- **缺少主源卡片**时，重新添加上面的仓库。如果输入仓库名后仍没有卡片，可用下方完整的 `/tree/main` 地址恢复。它保留原仓库身份，直接指定 main 分支。恢复后检查换挡提示，已安装的 2.1.17 应能识别 2.1.33 或更高版本。
- **已有主源卡片**时，先打开卡片查看渠道、组件数和错误信息。检查商店的来源筛选是否选了「全部来源」。如需切换渠道，等更新队列空闲后仅移除这张主源卡片，再添加同一仓库。不要卸载应用、删除运行组件源或把发布附件当成新来源添加。
- **本源的 MGU Store 0.9.63** 在「来源」页为已移除的 GitHub 应用源提供重新添加入口。也可在车机的「添加来源」中输入 `https://github.com/zhanyce/mgu-apps-zh/releases` 直接指定发布版本。旧版商店请用仓库名或下方分支地址。

### 保留的 main 分支源

也可继续使用原分支地址。

```text
https://github.com/zhanyce/mgu-apps-zh/tree/main
```

安装应用时，MGU Store 从 GitHub 获取对应的源码和构建配置，在车机上构建并安装。需要 BMW `oap-sdk` 的应用使用车机已有的 SDK。车机需能访问 GitHub。

### 配套运行组件

两个渠道都提供应用 GPU 渲染器和旋钮输入组件。Python、媒体后台等运行组件通过配套组件源从原项目下载，可用同一个入口添加。

```text
https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/catalog.json
```

### Cockpit+ 全屏仪表地图

主源提供 Cockpit+ 驾驶舱增强和全屏地图配套组件。安装时还需要原项目发布的专用渲染器 `cluster-render 2.9.11` 和地图组件 `waze-on-cluster 2.9.8`。专用运行组件源适用于准备安装 Cockpit+ 的车辆。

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

<!-- upstream-table:start -->

下表列出 124 个上游仓库及本合集收录的 258 款应用。
点击仓库名打开原项目，点击应用名查看本合集的源码和构建配置。括号内为应用清单中的原名。
应用功能和版本见 [应用目录](APPS.md)。

| 上游仓库 | 应用数 | 收录应用 |
| --- | ---: | --- |
| [1031527554/id7HC](https://github.com/1031527554/id7HC) | 1 | [HiCar 车机互联](sources/projects/1031527554--id7HC/apps/hicar7_app/) |
| [88994/mgu-apps](https://github.com/88994/mgu-apps) | 1 | [CarPlay 仪表投影（CarPlay Cluster）](sources/projects/88994--mgu-apps/apps/carplay_cluster/) |
| [8g6487/mgu-apps](https://github.com/8g6487/mgu-apps) | 1 | [闪灯设置（Light Flasher）](sources/projects/8g6487--mgu-apps/apps/light_flasher/) |
| [acrgroupja/Idrive7-rel](https://github.com/acrgroupja/Idrive7-rel) | 1 | [ACR 性能面板（ACR Performance）](sources/projects/acrgroupja--Idrive7-rel/apps/acrja_performance/) |
| [ahmad-abuzeineh/x5-mgu-companion](https://github.com/ahmad-abuzeineh/x5-mgu-companion) | 2 | [X5 驾驶与行程（X5 Drive）](sources/projects/ahmad-abuzeineh--x5-mgu-companion/apps/x5_drive/)、[X5 驾驶仪表（X5 Driver Display）](sources/projects/ahmad-abuzeineh--x5-mgu-companion/apps/x5_cluster_themes/) |
| [alexarghir98/AAR](https://github.com/alexarghir98/AAR) | 1 | [AAR 仪表主题（AAR Cluster Themes）](sources/projects/alexarghir98--AAR/apps/aar_cluster_themes/) |
| [alexp50/bmw-apps](https://github.com/alexp50/bmw-apps) | 18 | [HUD 显示设置（Drive HUD）](sources/projects/alexp50--bmw-apps/apps/drive_hud_full/)、[xDrive 仪表（xDrive Studio）](sources/projects/alexp50--bmw-apps/apps/xdrive_studio/)、[仪表摄像头（Night Vision Cluster）](sources/projects/alexp50--bmw-apps/apps/front_camera_cluster/)、[后排舒适控制（Rear Comfort）](sources/projects/alexp50--bmw-apps/apps/rear_comfort/)、[商店更新日志（Store Update Reader）](sources/projects/alexp50--bmw-apps/revisions/9c407b6be77b/apps/alexp50_store_update_reader/)、[座舱工具（Cockpit Tools）](sources/projects/alexp50--bmw-apps/revisions/30c9cdecf5e9/apps/cluster_light_keeper/)、[柴油颗粒捕集器（DPF Monitor）](sources/projects/alexp50--bmw-apps/apps/dpf_monitor/)、[氛围灯工作室（Ambient Studio）](sources/projects/alexp50--bmw-apps/apps/ambient_studio_full/)、[泊车距离（Parking & Clearance）](sources/projects/alexp50--bmw-apps/apps/parking_clearance/)、[空气悬架（Ride Height Studio）](sources/projects/alexp50--bmw-apps/apps/ride_height/)、[绿灯提醒（Green Light Alert）](sources/projects/alexp50--bmw-apps/apps/green_light_alert/)、[自动启停记录（Start/Stop Insight）](sources/projects/alexp50--bmw-apps/apps/start_stop_insight/)、[行程电脑（Road Trip Computer）](sources/projects/alexp50--bmw-apps/apps/road_trip_computer/)、[车载热点（Hotspot Studio）](sources/projects/alexp50--bmw-apps/apps/hotspot_studio/)、[车载网络（Vehicle Network）](sources/projects/alexp50--bmw-apps/apps/vehicle_network/)、[车辆健康（Vehicle Health Center）](sources/projects/alexp50--bmw-apps/apps/vehicle_health/)、[车辆遥测（Telemetry Studio）](sources/projects/alexp50--bmw-apps/apps/telemetry_studio/)、[驾驶辅助状态（ADAS Feature Probe）](sources/projects/alexp50--bmw-apps/apps/adas_feature_probe/) |
| [alexpereap/pereaperformance-idrive7-apps](https://github.com/alexpereap/pereaperformance-idrive7-apps) | 2 | [Perea 乙醇燃料数据（Flex Fuel）](sources/projects/alexpereap--pereaperformance-idrive7-apps/apps/perea_mhd_flex/)、[Perea 仪表主题（Cluster Themes）](sources/projects/alexpereap--pereaperformance-idrive7-apps/apps/perea_cluster_themes/) |
| [ALMSTRA/idv7lol](https://github.com/ALMSTRA/idv7lol) | 1 | [idv7lol 仪表](sources/projects/ALMSTRA--idv7lol/apps/idv7lol/) |
| [Alvis1337/mgu-ethanol](https://github.com/Alvis1337/mgu-ethanol) | 1 | [乙醇含量监测（Ethanol）](sources/projects/Alvis1337--mgu-ethanol/apps/alvis_ethanol/) |
| [angel-detailing/idrive7-ru](https://github.com/angel-detailing/idrive7-ru) | 1 | [车机系统监测（Системный монитор）](sources/projects/angel-detailing--idrive7-ru/apps/sys_monitor/) |
| [arefahmad/idrive7-apps](https://github.com/arefahmad/idrive7-apps) | 11 | [Aref 座舱氛围灯（Cabin Light）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_ambient/)、[Aref 抬头显示（HUD）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hud/)、[Aref 行车总览（Car Hub）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hub/)、[养护记录（Car Care）](sources/projects/arefahmad--idrive7-apps/apps/aref_carcare/)、[应用管理器（App Manager）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_apps/)、[行车监测（Car Watch）](sources/projects/arefahmad--idrive7-apps/apps/aref_carwatch/)、[车机接口目录（Car Explorer）](sources/projects/arefahmad--idrive7-apps/apps/aref_explorer/)、[车载歌词（Car Lyrics）](sources/projects/arefahmad--idrive7-apps/apps/aref_carlyrics/)、[轮胎设置（Tire Setup）](sources/projects/arefahmad--idrive7-apps/apps/aref_tires/)、[远程启动空调设置（Start Climate）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_startclimate/)、[预计到达时间（ETA Bar）](sources/projects/arefahmad--idrive7-apps/apps/aref_eta/) |
| [arwin-cc/mgu-apps](https://github.com/arwin-cc/mgu-apps) | 1 | [OBD 诊断桥接（OBD Bridge）](sources/projects/arwin-cc--mgu-apps/apps/noahg_obdbridge/) |
| [bcs-asia/app-store](https://github.com/bcs-asia/app-store) | 1 | [BCS Asia 商店](sources/projects/bcs-asia--app-store/apps/bcs_store/) |
| [beele/eldrive](https://github.com/beele/eldrive) | 1 | [elDrive 充电仪表](sources/projects/beele--eldrive/apps/eldrive/) |
| [benspa900/mon-vitals-idrive7](https://github.com/benspa900/mon-vitals-idrive7) | 2 | [F44 交通标志诊断（Diagnostic panneaux F44）](sources/projects/benspa900--mon-vitals-idrive7/apps/f44_traffic_diag/)、[Mon Vitals](sources/projects/benspa900--mon-vitals-idrive7/apps/benspa_vitals/) |
| [bigfu-99/bmw-hud-nav](https://github.com/bigfu-99/bmw-hud-nav) | 1 | [BMW HUD 路线提示](sources/projects/bigfu-99--bmw-hud-nav/apps/bmw_hud_nav/) |
| [bimmer-lab/apps](https://github.com/bimmer-lab/apps) | 2 | [HUD 小组件（HUD Widgets）](sources/projects/bimmer-lab--apps/apps/idrive_hud_widgets/)、[仪表主题（Cluster Themes）](sources/projects/bimmer-lab--apps/apps/cluster_themes/) |
| [BMWEnthusiastUK/mgu-storage-monitor](https://github.com/BMWEnthusiastUK/mgu-storage-monitor) | 1 | [MGU 存储查看器（MGU Storage Monitor）](sources/projects/BMWEnthusiastUK--mgu-storage-monitor/apps/ab_storage/) |
| [bord-web/chepa-racing](https://github.com/bord-web/chepa-racing) | 1 | [Chepa 赛道仪表（Chepa Racing）](sources/projects/bord-web--chepa-racing/apps/chepa_racing/) |
| [Brusk-eng/carplay-map-cluster](https://github.com/Brusk-eng/carplay-map-cluster) | 1 | [CarPlay 仪表地图开关](sources/projects/Brusk-eng--carplay-map-cluster/apps/carplay_map_toggle/) |
| [c3ms3n/ix3](https://github.com/c3ms3n/ix3) | 1 | [iX3 仪表主题（iX3 Themes）](sources/projects/c3ms3n--ix3/apps/ix3_themes/) |
| [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) | 15 | [eDrive 仪表](sources/projects/cauliflowermossgrape--idrive7-apps/apps/edrive/)、[Freedoom](sources/projects/cauliflowermossgrape--idrive7-apps/apps/doom/)、[ZF 8HP 变速箱（Transmission Config）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/zf8hp/)、[保养信息（Service）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/service/)、[制动测试（Brake Test）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/brake_test/)、[加速度仪（G-Force）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/gforce/)、[加速计时（Drag Timer）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/draggy/)、[发动机配置（Engine Config）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/live_adjustments/)、[实时数据（Live Data）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/live_data/)、[换挡提示（Redline）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/redline/)、[故障码（Fault Scanner）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/dtc_scanner/)、[暖机助手（Warm-Up）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/warmup/)、[氛围灯设置（Ambient config）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/ambient_config/)、[虚拟马力机（Virtual Dyno）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/dyno/)、[车辆仪表（M Vitals）](sources/projects/cauliflowermossgrape--idrive7-apps/apps/car_vitals/) |
| [cbcharlie/park-to-play](https://github.com/cbcharlie/park-to-play) | 1 | [Park To Play 驻车控制台](sources/projects/cbcharlie--park-to-play/apps/parktoplay_console/) |
| [chriskilagmail/bmw-weather-idrive7](https://github.com/chriskilagmail/bmw-weather-idrive7) | 1 | [车机天气（Clima）](sources/projects/chriskilagmail--bmw-weather-idrive7/apps/weather_bmw/) |
| [chyiz/idrive7-cluster-plus](https://github.com/chyiz/idrive7-cluster-plus) | 1 | [Cluster+ 仪表与抬头显示](sources/projects/chyiz--idrive7-cluster-plus/apps/cluster_metrics/) |
| [chyiz/idrive7-dashcam-sender](https://github.com/chyiz/idrive7-dashcam-sender) | 1 | [行车记录仪视频管理（Dashcam Sender）](sources/projects/chyiz--idrive7-dashcam-sender/apps/dashcam_sender/) |
| [chyiz/idrive7-picture-frame](https://github.com/chyiz/idrive7-picture-frame) | 1 | [车载相册（Picture Frame）](sources/projects/chyiz--idrive7-picture-frame/apps/picture_frame/) |
| [chyiz/mgu-localsend](https://github.com/chyiz/mgu-localsend) | 1 | [LocalSend 文件传输（MGU LocalSend）](sources/projects/chyiz--mgu-localsend/apps/localsend/) |
| [Cloudys111/CLSTR](https://github.com/Cloudys111/CLSTR) | 1 | [KurdBimmer 仪表主题（KurdBimmer Themes）](sources/projects/Cloudys111--CLSTR/apps/kurdbimmer_themes/) |
| [clucraft/halflife-idrive](https://github.com/clucraft/halflife-idrive) | 1 | [Half-Life 驻车启动器](sources/projects/clucraft--halflife-idrive/apps/clucraft_halflife/) |
| [clucraft/swarm-idrive](https://github.com/clucraft/swarm-idrive) | 1 | [Swarm Drive](sources/projects/clucraft--swarm-idrive/apps/clucraft_swarm/) |
| [cruzen991/Cluster](https://github.com/cruzen991/Cluster) | 1 | [ARC 经典仪表（ARC Cluster）](sources/projects/cruzen991--Cluster/apps/mx_classic_cluster/) |
| [Dante1243/dante-idrive-apps](https://github.com/Dante1243/dante-idrive-apps) | 1 | [E85 燃料配比（E85 Blend）](sources/projects/Dante1243--dante-idrive-apps/apps/e85/) |
| [DimonPrograms/dimonprograms-apps](https://github.com/DimonPrograms/dimonprograms-apps) | 15 | [12 V 电池（Battery & Electrical）](sources/projects/DimonPrograms--dimonprograms-apps/apps/dimon_battery/)、[Dimon G 值仪表（G-Force）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_gforce/)、[Dimon ZF 8HP 数据（Transmission Config）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_zf8hp/)、[Dimon 保养信息（Service）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_service/)、[Dimon 制动测试（Brake Test）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_brake_test/)、[Dimon 加速计时（Drag Timer）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_draggy/)、[Dimon 发动机设置（Engine Config）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_live_adjustments/)、[Dimon 实时数据（Live Data）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_live_data/)、[Dimon 换挡提示（Redline）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_redline/)、[Dimon 故障码扫描（Fault Scanner）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_dtc_scanner/)、[Dimon 暖机助手（Warm-Up）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_warmup/)、[Dimon 电驱数据（eDrive）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_edrive/)、[Dimon 虚拟马力机（Virtual Dyno）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_dyno/)、[Dimon 车辆仪表（M Vitals）](sources/projects/DimonPrograms--dimonprograms-apps/revisions/5031c0287c4e/apps/dimon_car_vitals/)、[赛道计圈（Track Mode）](sources/projects/DimonPrograms--dimonprograms-apps/apps/dimon_track_mode/) |
| [dmyat/smiley](https://github.com/dmyat/smiley) | 1 | [Smiley 性能仪表（PERFORMANCE）](sources/projects/dmyat--smiley/apps/smiley/) |
| [dorindumitras/mgu-widget-app](https://github.com/dorindumitras/mgu-widget-app) | 1 | [MGU 首页应用入口（MGU widget app）](sources/projects/dorindumitras--mgu-widget-app/apps/dorin_mguhome/) |
| [dzooky/bmrmodz](https://github.com/dzooky/bmrmodz) | 1 | [加油记录（Spritmonitor）](sources/projects/dzooky--bmrmodz/apps/spritmonitor/) |
| [efzer1337-VP/idrive7-cluster](https://github.com/efzer1337-VP/idrive7-cluster) | 1 | [仪表组件编辑器（Cluster）](sources/projects/efzer1337-VP--idrive7-cluster/apps/owner_cluster_control/) |
| [ENJATZ/idrive7-apps](https://github.com/ENJATZ/idrive7-apps) | 1 | [M Drive 驾驶面板](sources/projects/ENJATZ--idrive7-apps/apps/m_drive/) |
| [eroobeeroo/idrive7-cluster-info](https://github.com/eroobeeroo/idrive7-cluster-info) | 3 | [仪表中央数据（Cluster Centre）](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_centre/)、[仪表信息叠加（Cluster Info）](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_info/)、[仪表布局（Cluster Layouts）](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_layouts/) |
| [Freeway6/BMWeDriveApps](https://github.com/Freeway6/BMWeDriveApps) | 4 | [电动车充电曲线（Ladekurve）](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_charge/)、[电动车能效助手（Effizienz-Coach）](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_coach/)、[电池预调节状态（Vorkonditionierung）](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_precond/)、[能量回收数据（Rekuperation）](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_regen/) |
| [giuseppesalatino-boop/mgu-apps](https://github.com/giuseppesalatino-boop/mgu-apps) | 5 | [DPF 仪表（DPF Monitoring）](sources/projects/giuseppesalatino-boop--mgu-apps/dpf-monitoring/app/)、[IPTV 播放列表（IPTV M3U）](sources/projects/giuseppesalatino-boop--mgu-apps/iptv-m3u/apps/iptv_m3u/)、[xDrive 四驱数据（xDrive Live Data）](sources/projects/giuseppesalatino-boop--mgu-apps/xdrive-live-data/app/)、[加减速计时（True Time）](sources/projects/giuseppesalatino-boop--mgu-apps/true-time/app/)、[增压仪表（ECU Live Data）](sources/projects/giuseppesalatino-boop--mgu-apps/ecu-live-data/app/) |
| [glnulled/bmw-apps](https://github.com/glnulled/bmw-apps) | 1 | [驾驶员配置管理（Driver profiles）](sources/projects/glnulled--bmw-apps/apps/glnulled_driver_profiles/) |
| [GothamMGU/gotham-community](https://github.com/GothamMGU/gotham-community) | 1 | [Gotham 仪表（Gotham Cluster）](sources/projects/GothamMGU--gotham-community/apps/gotham_cluster/) |
| [hexlay/idrive7-custom-apps](https://github.com/hexlay/idrive7-custom-apps) | 3 | [M-Copilot](sources/projects/hexlay--idrive7-custom-apps/apps/m_copilot/)、[Spotify Connect](sources/projects/hexlay--idrive7-custom-apps/apps/spotify/)、[格鲁吉亚限速提示（Speed Limit）](sources/projects/hexlay--idrive7-custom-apps/apps/speed_limit/) |
| [hexlay/idrive7-system-monitor](https://github.com/hexlay/idrive7-system-monitor) | 1 | [系统监视器（System Monitor）](sources/projects/hexlay--idrive7-system-monitor/apps/sys_monitor/) |
| [hiawind/idrive7-cockpit-plus](https://github.com/hiawind/idrive7-cockpit-plus) | 1 | [Cockpit+ 全屏驾驶舱（hiawind 版）](sources/projects/hiawind--idrive7-cockpit-plus/apps/id7_cockpit_plus_fork/) |
| [hubertpacholek/Bmw-airplay](https://github.com/hubertpacholek/Bmw-airplay) | 1 | [HP AirPlay（AirPlay HP）](sources/projects/hubertpacholek--Bmw-airplay/apps/hp_airplay/) |
| [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) | 1 | [Cockpit+ 驾驶舱增强](sources/projects/Hyperionism--idrive7-cockpit-plus/apps/id7_cockpit_plus/) |
| [iAbadia/idrive-games](https://github.com/iAbadia/idrive-games) | 1 | [M Arcade 驻车游戏](sources/projects/iAbadia--idrive-games/apps/iabadia_m_arcade/) |
| [inwoodharrison-cpu/Hazway-Cluster-](https://github.com/inwoodharrison-cpu/Hazway-Cluster-) | 2 | [Hazway 仪表（Hazway Cluster）](sources/projects/inwoodharrison-cpu--Hazway-Cluster-/apps/hazway_cluster/)、[Hazway 音乐（Hazway Music）](sources/projects/inwoodharrison-cpu--Hazway-Cluster-/apps/hazway_music/) |
| [istt1899/bmw-kaluga-cameras](https://github.com/istt1899/bmw-kaluga-cameras) | 1 | [地区测速提示](sources/projects/istt1899--bmw-kaluga-cameras/apps/marku_kaluga_cameras/) |
| [italomoraes/zelador-carro](https://github.com/italomoraes/zelador-carro) | 1 | [仪表显示测试](sources/projects/italomoraes--zelador-carro/apps/italo_telas_teste/) |
| [ivanivanov23022005-pixel/mgu-drive](https://github.com/ivanivanov23022005-pixel/mgu-drive) | 1 | [C365 驾驶仪表（Drive）](sources/projects/ivanivanov23022005-pixel--mgu-drive/apps/c365_drive/) |
| [james10424/idrive7-custom](https://github.com/james10424/idrive7-custom) | 1 | [自定义 HUD（Custom HUD）](sources/projects/james10424--idrive7-custom/apps/custom_hud/) |
| [jmwhelan/Fitviewer](https://github.com/jmwhelan/Fitviewer) | 1 | [Fit Viewer 行车录像](sources/projects/jmwhelan--Fitviewer/apps/fitviewer_dashcam/) |
| [juaneteavilan-spec/track-day-mode](https://github.com/juaneteavilan-spec/track-day-mode) | 1 | [M240i 赛道模式（Track Day Mode）](sources/projects/juaneteavilan-spec--track-day-mode/apps/m240_track_day/) |
| [JustAnotherPU/mgu-apps](https://github.com/JustAnotherPU/mgu-apps) | 1 | [资源监视器（iDrive Monitor）](sources/projects/JustAnotherPU--mgu-apps/apps/jap_sysmon/) |
| [JustAnotherPU/moonride](https://github.com/JustAnotherPU/moonride) | 1 | [Moonride 游戏串流](sources/projects/JustAnotherPU--moonride/apps/jap_moonride/) |
| [JustAnotherPU/ridetube](https://github.com/JustAnotherPU/ridetube) | 1 | [RideTube](sources/projects/JustAnotherPU--ridetube/apps/jap_ridetube/) |
| [JustAnotherPU/ridewatch](https://github.com/JustAnotherPU/ridewatch) | 1 | [RideWatch 摄像头](sources/projects/JustAnotherPU--ridewatch/apps/jap_ridewatch/) |
| [JustAnotherPU/waze-hud](https://github.com/JustAnotherPU/waze-hud) | 1 | [JAP Waze 仪表版](sources/projects/JustAnotherPU--waze-hud/apps/jap_waze_cluster/) |
| [JustG20/g20-sport-plus-cluster](https://github.com/JustG20/g20-sport-plus-cluster) | 1 | [M340i 赛道仪表（M340i Track）](sources/projects/JustG20--g20-sport-plus-cluster/apps/justg20_m340i_track/) |
| [KalinYorgov/idrive7_opf_app](https://github.com/KalinYorgov/idrive7_opf_app) | 1 | [汽油颗粒捕集器监测（OPF Monitor）](sources/projects/KalinYorgov--idrive7_opf_app/apps/idrive7_opf_app/) |
| [kazdenleo/mgu-car-expenses](https://github.com/kazdenleo/mgu-car-expenses) | 3 | [座舱氛围灯](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_lights/)、[用车记账](sources/projects/kazdenleo--mgu-car-expenses/apps/car_expenses/)、[附近见闻](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_nearby/) |
| [KhiSpec/idrive7-apps](https://github.com/KhiSpec/idrive7-apps) | 3 | [G’s Dash 多主题仪表（G's Dash）](sources/projects/KhiSpec--idrive7-apps/apps/ng_gsdash/)、[G’s Music 播放器（G's Music）](sources/projects/KhiSpec--idrive7-apps/apps/ng_spotify/)、[G’s TV 驻车播放器（G's TV）](sources/projects/KhiSpec--idrive7-apps/apps/ng_tv/) |
| [kittu5523/id7-cluster](https://github.com/kittu5523/id7-cluster) | 1 | [Kluster 飞行仪表主题](sources/projects/kittu5523--id7-cluster/apps/kluster/) |
| [kokaonee/MGU-Apps](https://github.com/kokaonee/MGU-Apps) | 2 | [主动格栅控制（AGS Control）](sources/projects/kokaonee--MGU-Apps/apps/ags_control/)、[车机文件浏览器（File Explorer）](sources/projects/kokaonee--MGU-Apps/apps/file_explorer/) |
| [leochao1212/eva-hud](https://github.com/leochao1212/eva-hud) | 1 | [Shadow 仪表](sources/projects/leochao1212--eva-hud/apps/shadow_dash/) |
| [leschi/mgu-media-client](https://github.com/leschi/mgu-media-client) | 1 | [Jellyfin 媒体客户端（Media Client）](sources/projects/leschi--mgu-media-client/apps/media/) |
| [m1abramyan/m1cluster](https://github.com/m1abramyan/m1cluster) | 1 | [Retro 复古仪表（Retro Cluster）](sources/projects/m1abramyan--m1cluster/apps/manuk_retro_cluster/) |
| [M850i-amn/idrive7-apps](https://github.com/M850i-amn/idrive7-apps) | 2 | [CarPlay HUD 歌词](sources/projects/M850i-amn--idrive7-apps/apps/amn_hudlyrics/)、[转向侧向视图（Side View）](sources/projects/M850i-amn--idrive7-apps/apps/amn_sideview/) |
| [marilykinson-glitch/mgu-tailscale-qr](https://github.com/marilykinson-glitch/mgu-tailscale-qr) | 1 | [Tailscale 配对二维码](sources/projects/marilykinson-glitch--mgu-tailscale-qr/apps/tailscale_qr/) |
| [markoni1408/mgu-homeassistant](https://github.com/markoni1408/mgu-homeassistant) | 1 | [Home Assistant 车机面板](sources/projects/markoni1408--mgu-homeassistant/apps/mdev_homeassistant/) |
| [massilucio97-eng/idrive7-apps](https://github.com/massilucio97-eng/idrive7-apps) | 2 | [同步歌词（Testi）](sources/projects/massilucio97-eng--idrive7-apps/lyrics/apps/mas_testi/)、[意大利加油站（Carburante）](sources/projects/massilucio97-eng--idrive7-apps/apps/mas_carburante/) |
| [mazzahaker/idrive8-features](https://github.com/mazzahaker/idrive8-features) | 1 | [xDrive 模式管理](sources/projects/mazzahaker--idrive8-features/apps/mazzahaker_xdrive_remover/) |
| [metil31/idrive-apps](https://github.com/metil31/idrive-apps) | 1 | [行车温度叠加（Drive Temps）](sources/projects/metil31--idrive-apps/apps/drive_temps/) |
| [mistergahan/mgu-backgammon](https://github.com/mistergahan/mgu-backgammon) | 2 | [方块堆叠](sources/projects/mistergahan--mgu-backgammon/apps/dk_tetris/)、[西洋双陆棋](sources/projects/mistergahan--mgu-backgammon/apps/dk_backgammon/) |
| [mlurker/bmw-idrive7-advokat](https://github.com/mlurker/bmw-idrive7-advokat) | 1 | [Advokat 发动机设置（Advokat Engine Config）](sources/projects/mlurker--bmw-idrive7-advokat/apps/advokat_live_adjustments/) |
| [NamelsMissing/mgu-apps](https://github.com/NamelsMissing/mgu-apps) | 12 | [G21 加热控制（Heating Comfort）](sources/projects/NamelsMissing--mgu-apps/apps/g21_wheelheat/)、[G21 氛围灯（Ambient Lighting）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/g21_ambient/)、[GIF 首页组件（GIF Home）](sources/projects/NamelsMissing--mgu-apps/apps/gif_home/)、[MGU 视频中心（MGU Video Hub）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_video_hub/)、[MGU 音频诊断（MGU Audio Diagnostics）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_audio_diagnostics/)、[MGU 驻车游戏机（Game Station）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_gamestation/)、[主动声浪（Active Sound）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/active_sound/)、[仪表歌词（Cluster Lyrics）](sources/projects/NamelsMissing--mgu-apps/apps/cluster_lyrics/)、[外部灯光展示（Light Show）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/light_show/)、[自定义仪表（Custom Cluster）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/custom_cluster/)、[节能驾驶教练（Eco Coach）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/eco_coach/)、[音频均衡器（Equalizer）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/equalizer/) |
| [NamelsMissing/mgu-apps-beta](https://github.com/NamelsMissing/mgu-apps-beta) | 3 | [Blitzer 状态（Blitzer Status）](sources/projects/NamelsMissing--mgu-apps-beta/apps/blitzer_status/)、[远程启动诊断（Remote Start Diagnostics）](sources/projects/NamelsMissing--mgu-apps-beta/apps/remote_start_diagnostics/)、[驻车小游戏（MGU GameSnacks）](sources/projects/NamelsMissing--mgu-apps-beta/apps/mgu_gamesnacks/) |
| [NamelsMissing/mgu-chatgpt-bridge](https://github.com/NamelsMissing/mgu-chatgpt-bridge) | 2 | [BMW AI 助手（AI Companion）](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/mgu_chatgpt_bridge/)、[车辆数据总览（Vehicle Data）](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/vehicle_data/) |
| [Nico1003/better-drive](https://github.com/Nico1003/better-drive) | 1 | [驾驶风格教练（Fahrstil-Coach）](sources/projects/Nico1003--better-drive/apps/drive_coach/) |
| [onurciner/bmw-id-cockpit-tube](https://github.com/onurciner/bmw-id-cockpit-tube) | 1 | [CockpitTube](sources/projects/onurciner--bmw-id-cockpit-tube/apps/onur_bmw_id_cockpit_tube/) |
| [onurciner/roi-cluster](https://github.com/onurciner/roi-cluster) | 1 | [ROI 仪表主题（Cluster Themes）](sources/projects/onurciner--roi-cluster/apps/roiteam_cluster_themes/) |
| [openringlabs/m-apps](https://github.com/openringlabs/m-apps) | 1 | [仪表挡位叠加（Center Gear Overlay）](sources/projects/openringlabs--m-apps/apps/gear_overlay/) |
| [p0nyque/mgu-custom-obd-indicators](https://github.com/p0nyque/mgu-custom-obd-indicators) | 1 | [F 系列仪表（F-Series Cluster）](sources/projects/p0nyque--mgu-custom-obd-indicators/apps/f_series_cluster/) |
| [Paget96/Paget96-Garage](https://github.com/Paget96/Paget96-Garage) | 9 | [车机健康面板（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_health/)、[车机待机面板（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_standby/)、[车机抬头显示（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_hud/)、[车机排气状态（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_exhaust/)、[车机数据记录（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_datalog/)、[车机灯光面板（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_lights/)、[车机电驱数据（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_electric/)、[车机路况面板（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_roadconditions/)、[车机驻车视频（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_video/) |
| [PenguinDukeYDAuto/idrive7-EVAHUD](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD) | 1 | [EVA 抬头显示](sources/projects/PenguinDukeYDAuto--idrive7-EVAHUD/apps/eva_hud/) |
| [pinguinooo/idrive7-apps](https://github.com/pinguinooo/idrive7-apps) | 4 | [Adam 车机日志（Car Logs）](sources/projects/pinguinooo--idrive7-apps/revisions/f61faf19b25b/apps/adam_carlogs/)、[M Track 仪表（M Track Cluster）](sources/projects/pinguinooo--idrive7-apps/apps/adam_mtrack/)、[动力仪表（Engine Vitals）](sources/projects/pinguinooo--idrive7-apps/apps/adam_vitals/)、[换挡灯（Shift Lights）](sources/projects/pinguinooo--idrive7-apps/apps/adam_shiftlights/) |
| [pllanaio/mgu-browser](https://github.com/pllanaio/mgu-browser) | 1 | [车机浏览器](sources/projects/pllanaio--mgu-browser/apps/mgu_browser/) |
| [Provenperformancesolutions/proven-apps](https://github.com/Provenperformancesolutions/proven-apps) | 4 | [Proven 加速计时（Proven Drag）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drag/)、[Proven 实时仪表（Proven Gauges）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_gauges/)、[Proven 暖机助手（Proven Warm-Up）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_warmup/)、[Proven 漂移记录（Proven Drift）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drift/) |
| [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) | 1 | [地图仪表盘显示](sources/projects/robertnisipeanu--idrive-apps/apps/robertn_waze_cluster/) |
| [robertnisipeanu/mgu-store](https://github.com/robertnisipeanu/mgu-store) | 1 | [MGU Store](sources/projects/robertnisipeanu--mgu-store/apps/robertn_store/) |
| [romeoatoyandeveloper/sakura-cluster](https://github.com/romeoatoyandeveloper/sakura-cluster) | 1 | [驾驶模式显示（Drive Mode）](sources/projects/romeoatoyandeveloper--sakura-cluster/apps/drive_mode/) |
| [RubenRios/GearHUD](https://github.com/RubenRios/GearHUD) | 1 | [HUD 挡位显示（GearHUD）](sources/projects/RubenRios--GearHUD/apps/rubenrios_gearhud/) |
| [samagotia/idrive7](https://github.com/samagotia/idrive7) | 1 | [Samagotia 仪表主题（Samagotia Clusters）](sources/projects/samagotia--idrive7/apps/samagotia_clusters/) |
| [sargsyanvlad/ogni](https://github.com/sargsyanvlad/ogni) | 1 | [Ogni 灯光](sources/projects/sargsyanvlad--ogni/apps/ogni/) |
| [sas46/idrive7_dpf_app](https://github.com/sas46/idrive7_dpf_app) | 1 | [颗粒捕集器监测（DPF/OPF Monitor）](sources/projects/sas46--idrive7_dpf_app/apps/idrive7_dpf_app/) |
| [schnimo/qm-apps](https://github.com/schnimo/qm-apps) | 1 | [QM Motorsport 赛道仪表（QLD Motorsport）](sources/projects/schnimo--qm-apps/apps/qm_motorsport/) |
| [SleepyK911/RideBili](https://github.com/SleepyK911/RideBili) | 1 | [RideBili](sources/projects/SleepyK911--RideBili/apps/ride_bili/) |
| [snorkmitzumi/idrive-apps](https://github.com/snorkmitzumi/idrive-apps) | 1 | [Cockpit 综合面板](sources/projects/snorkmitzumi--idrive-apps/apps/cockpit_combo/) |
| [solefir-org/penky_g20-mgu](https://github.com/solefir-org/penky_g20-mgu) | 1 | [Penky G20 纸牌](sources/projects/solefir-org--penky_g20-mgu/apps/penky_g20/) |
| [StepwiseCord804/Idrive_7_new_apps](https://github.com/StepwiseCord804/Idrive_7_new_apps) | 4 | [SWC 仪表（Cluster）](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_cluster/)、[SWC 燃料数据（Flex Fuel）](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_flex/)、[车机任务管理器（Task Manager）](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_tasks/)、[驻车卡拉 OK（Karaoke）](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_karaoke/) |
| [suhailpatel/id7-apps](https://github.com/suhailpatel/id7-apps) | 1 | [胎压仪表（TyreWatch）](sources/projects/suhailpatel--id7-apps/apps/tyrewatch/) |
| [SzymonStach19/eco-quest](https://github.com/SzymonStach19/eco-quest) | 1 | [Eco Quest 节能驾驶](sources/projects/SzymonStach19--eco-quest/apps/szs_ecoquest/) |
| [SzymonStach19/engine-gauges](https://github.com/SzymonStach19/engine-gauges) | 1 | [SZS 发动机仪表（Silnik）](sources/projects/SzymonStach19--engine-gauges/apps/szs_engine/) |
| [SzymonStach19/horology-cluster](https://github.com/SzymonStach19/horology-cluster) | 1 | [Horology 腕表仪表（Horology Cluster）](sources/projects/SzymonStach19--horology-cluster/apps/szs_horology/) |
| [SzymonStach19/m-logo-overlay](https://github.com/SzymonStach19/m-logo-overlay) | 1 | [SZS M 徽标（M Logo Overlay）](sources/projects/SzymonStach19--m-logo-overlay/apps/szs_mlogo/) |
| [T3RRORTOAST/ambient-colorwheel](https://github.com/T3RRORTOAST/ambient-colorwheel) | 1 | [氛围灯调色盘（Ambient）](sources/projects/T3RRORTOAST--ambient-colorwheel/apps/gs_ambient/) |
| [TheoneLT83/CarTube](https://github.com/TheoneLT83/CarTube) | 1 | [CarTube 驻车视频](sources/projects/TheoneLT83--CarTube/apps/cartube/) |
| [thexozzz/idrive7-apps](https://github.com/thexozzz/idrive7-apps) | 1 | [G21 问候组件](sources/projects/thexozzz--idrive7-apps/apps/g21_hello/) |
| [tjmodsss/tjm-apps](https://github.com/tjmodsss/tjm-apps) | 5 | [TJM E39 M5 仪表（TJM E39 M5 Cluster）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/apex_dash/)、[TJM F30 仪表（TJM F30 Cluster）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/f30_cluster/)、[TJM XtraBoost 监控（TJM XtraBoost Guard）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/xtraboost_guard/)、[TJM 仪表主题（TJM Instrument Themes）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/zekai_cluster_themes/)、[仪表导航卡片（TJM Nav Card）](sources/projects/tjmodsss--tjm-apps/apps/cluster_nav_card/) |
| [trnaslan/flexfuel-idrive8](https://github.com/trnaslan/flexfuel-idrive8) | 1 | [Flex Fuel 燃料数据](sources/projects/trnaslan--flexfuel-idrive8/apps/flex_fuel/) |
| [Vizualyse/idrive-apps](https://github.com/Vizualyse/idrive-apps) | 5 | [Moonlight 串流](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_moonlight/)、[Steam 客户端](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_steam/)、[Vizualyse Chromium](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_chromium/)、[Vizualyse 仪表](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cluster/)、[Vizualyse 投屏](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cast/) |
| [VladislavPenchev/mgu-indicator-cinema](https://github.com/VladislavPenchev/mgu-indicator-cinema) | 1 | [指示灯动画（Indicator Cinema）](sources/projects/VladislavPenchev--mgu-indicator-cinema/apps/vgp_indicator_cinema/) |
| [VladislavPenchev/mgu-light-inspector](https://github.com/VladislavPenchev/mgu-light-inspector) | 1 | [灯光模块诊断（Light Inspector (read only)）](sources/projects/VladislavPenchev--mgu-light-inspector/apps/vgp_light_inspector/) |
| [vucko-adv/apps](https://github.com/vucko-adv/apps) | 2 | [Blitzer 道路提醒](sources/projects/vucko-adv--apps/apps/blitzer/)、[Zeiger 仪表主题](sources/projects/vucko-adv--apps/apps/zeiger/) |
| [WoodyCode23/woody-apps](https://github.com/WoodyCode23/woody-apps) | 12 | [Woody Link](sources/projects/WoodyCode23--woody-apps/apps/woodr_link/)、[Woody 只读诊断（Diagnostics）](sources/projects/WoodyCode23--woody-apps/apps/woodr_diag/)、[Woody 开发 HUD（Dev HUD）](sources/projects/WoodyCode23--woody-apps/apps/woodr_devhud/)、[Woody 抬头显示（HUD）](sources/projects/WoodyCode23--woody-apps/apps/woodr_hud/)、[Woody 智能家居（Home Assistant）](sources/projects/WoodyCode23--woody-apps/apps/woodr_hass/)、[Woody 暖机 HUD（Warm-Up HUD）](sources/projects/WoodyCode23--woody-apps/apps/woodr_warmhud/)、[Woody 氛围灯（Ambient Studio）](sources/projects/WoodyCode23--woody-apps/apps/woodr_ambient/)、[Woody 行程记录（Drive Log）](sources/projects/WoodyCode23--woody-apps/apps/woodr_drivelog/)、[Woody 行车录像（Dashcam）](sources/projects/WoodyCode23--woody-apps/apps/woodr_dashcam/)、[Woody 起步计时（Launch）](sources/projects/WoodyCode23--woody-apps/apps/woodr_launch/)、[屏幕校准工具（Screen Lab）](sources/projects/WoodyCode23--woody-apps/apps/woodr_screenlab/)、[输入事件查看器（Input Lab）](sources/projects/WoodyCode23--woody-apps/apps/woodr_inputlab/) |
| [yarfer2021-prog/mgu-apps](https://github.com/yarfer2021-prog/mgu-apps) | 2 | [Active Sound Drive](sources/projects/yarfer2021-prog--mgu-apps/apps/active_sound_drive/)、[仪表节日灯光（CristmasCluster）](sources/projects/yarfer2021-prog--mgu-apps/apps/cristmas_cluster/) |
| [Yaz210g/nrp-idrive-apps](https://github.com/Yaz210g/nrp-idrive-apps) | 1 | [NRP 发动机数据（NRP Dashboard）](sources/projects/Yaz210g--nrp-idrive-apps/apps/nrp_dash/) |
| [ytx9i/over9-sport](https://github.com/ytx9i/over9-sport) | 3 | [OVER 9 反应测试（OVER 9 Reaction）](sources/projects/ytx9i--over9-sport/apps/over9_reaction/)、[OVER 9 放松场景（OVER 9 Relax）](sources/projects/ytx9i--over9-sport/apps/over9_scenes/)、[OVER 9 联系方式](sources/projects/ytx9i--over9-sport/apps/over9/) |
| [Zakh294/bmw-sugar-apps](https://github.com/Zakh294/bmw-sugar-apps) | 2 | [Samsung DeX 投屏（DeX Drive）](sources/projects/Zakh294--bmw-sugar-apps/apps/dex_drive/)、[道路摄像头提醒（SpeedCam）](sources/projects/Zakh294--bmw-sugar-apps/apps/speedcam_ua/) |

<!-- upstream-table:end -->

## 维护

新增应用时在 `mgu-repo.json` 注册，更新时保持原 ID 并提高应用版本。推送到 `main` 会[自动构建并发布](https://github.com/zhanyce/mgu-apps-zh/actions/workflows/catalog.yml)，原有包按版本复用。详见[自动打包与 ID7 接口检查](docs/releases.md)及[发布与故障恢复](tools/catalog/README.md)。

| 路径 | 内容 |
| --- | --- |
| [mgu-repo.json](mgu-repo.json) | MGU Store 源码入口、构建方式和运行依赖 |
| [sources/projects/](sources/projects/) | 按原项目归档的源码，`SOURCE.json` 记录原项目提交和归档 SHA-256 |
| [sources/shared/](sources/shared/) | 按内容分组的构建工具、运行库、字体和中文诊断词库 |
| [sources/zh/](sources/zh/) | 共用简体中文词条和字库 |
| 各应用的 `store-source.json` 或 `mgu-app.json` | 源码版本、中文译文或车机链接所需的模块 |
| [runtime/catalog.json](runtime/catalog.json) | 上游发布的配套运行组件版本、下载地址和 SHA-256 |

更新应用时固定到原项目的完整 Git 提交，维护中文界面用词，并核对它需要的运行组件。应用使用独立的三段版本号。更新源码或译文时提高相应版本，再更新目录和检查清单。

`python3 tools/build.py index` 根据 `data/apps.json` 和 `mgu-repo.json` 更新应用目录及上游仓库表。

在 `translations` 中维护固定词条，在 `displayTemplates` 中维护含读数的整句提示。同步应用时核对运行时文案和译文的数字占位符。Redline 的整句翻译调用位于 `main.js` 和 `shiftpages.js`。

```sh
python3 tools/build.py index
python3 tools/build.py check
python3 tools/check_source_repo.py
```

### 共享构建文件

MGU Store 通过 GitHub 的递归文件清单定位每个应用的源码。[清单读取上限为 4 MiB](https://github.com/robertnisipeanu/mgu-store/blob/b744890f90ada37226336b132d726242be85c177/native/mgu-updater/go/sources_github.go#L210)，按解压后的 JSON 计算。读取失败会[回退到整仓下载](https://github.com/robertnisipeanu/mgu-store/blob/b744890f90ada37226336b132d726242be85c177/native/mgu-updater/go/sources_github.go#L1156-L1164)。此时不同应用都可能显示 64 MB，随后超限。更新前请在提交所用的工作目录运行 `python3 tools/check_source_repo.py`，检查清单大小和源码归档。

部分构建工具、上游参考源码和仪表资源按原目录存放在 `store-files.tar.gz` 中。商店仍按原有路径下载，由 `tools/build_source_app.py` 在临时目录中还原文件和执行权限。维护归档时，在仓库外展开并编辑，再生成新归档。例如：

```sh
archive=sources/projects/cauliflowermossgrape--idrive7-apps/revisions/17c89f12794d/kit/runtime/store-files.tar.gz
work=$(mktemp -d)
python3 tools/source_archive.py "$archive" "$work/files"
# 编辑 "$work/files" 下的文件后执行
python3 tools/source_archive.py "$work/files" "$work/store-files.tar.gz"
```

核对新归档后替换原位置的文件，重新运行检查并构建受影响的应用。请保留应用清单、构建入口、许可证和署名原件。每个归档只合并由同一组应用下载的文件。未使用上述构建脚本的应用和工具仍需直接提供文件。

MGU Store 按应用下载源码。每个应用的目录、构建脚本和 `build.shared` 合计最多 400 个文件，`mgu-repo.json` 最多 1 MiB。在临时目录中按这些路径准备构建输入，保留原项目的许可证、署名和版本记录。

1. 在 `store-source.json` 的 `sharedKit` 中列出应用使用的共享目录名，在 `mgu-repo.json` 的 `build.shared` 中按相同顺序加入对应的 `sources/shared/<目录名>`。构建脚本将这些文件复制到应用使用的 `kit` 目录后再应用译文。
2. 仅当整组文件的相对路径、内容和执行权限均相同时才复用。版本有差异时，把不同的文件留在项目目录或建立新的共享目录，移除冲突的引用。共享目录名取 `tools/check_source_repo.py` 中 `shared_kit_key` 计算的摘要。
3. 故障码应用共用一份 `diagnostic-full.zh-CN.json`。同步时只保留简体中文诊断词库，排除字体缓存、车机 SDK 和构建输出。
4. 运行上述检查，再构建所有受影响的应用。只调整源码存放位置时，解包比较文件内容和权限，结果一致时保留应用版本。

部分应用复用其他项目目录下内容相同的字体和语言资源。应用的 `SOURCE.json` 在 `sharedAssets` 中记录构建时的目标路径、源文件和 SHA-256。`build.shared` 列出下载路径。[构建脚本](tools/build_with_assets.py) 校验摘要和执行权限后，在临时目录中还原这些文件。更新共用资源时，请同时验证引用它的应用。

欢迎提交新应用和译文修订。新增应用请注明原仓库地址、源码许可证、适用的 iDrive 版本和所需的运行组件。反馈显示问题时，请注明应用 ID、版本、界面位置和车机型号。

## 来源与许可

各应用的源码保留原项目的版权声明、许可证与署名，简体中文译文随源码维护。应用、字体和运行组件适用各自的许可证。本仓库原创的目录说明和构建工具采用 MIT 许可证。[构建工具许可证](LICENSE) · [上游许可证目录](licenses/)

Cockpit+ 源码采用 GPL-3.0 许可证。仪表布局、仪表中央数据和仪表信息叠加采用上游的 PolyForm Noncommercial 1.0.0 许可证，供非商业使用。[Cockpit+ 许可证](sources/projects/Hyperionism--idrive7-cockpit-plus/LICENSE) · [仪表应用许可证](sources/projects/eroobeeroo--idrive7-cluster-info/LICENSE)

Freedoom 使用的 WebAssembly 引擎及其构建脚本对应的源码随仓库提供。[Doom 引擎源码](sources/doomgeneric.tar.gz)
