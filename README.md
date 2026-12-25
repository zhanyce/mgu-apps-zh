# BMW iDrive 7 中文应用源

我是 [zhanyce](https://github.com/zhanyce)，为 BMW iDrive 7 车主维护这个免费开源的 MGU Store 应用源。**我开发的独立应用是[音乐封面背景](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/)。** 我还给两款社区应用增加了[导航徽标和应用源恢复功能](#我给上游应用增加的功能)。

[在车机中添加来源](#在车机中添加来源) · [应用功能与版本](APPS.md) · [源码索引](#上游仓库与收录应用) · [最新发布](https://github.com/zhanyce/mgu-apps-zh/releases/latest) · [反馈问题](https://github.com/zhanyce/mgu-apps-zh/issues)

<a name="收录范围"></a>

## 应用作者与中文来源

[2026 年 12 月 25 日的应用目录](https://github.com/zhanyce/mgu-apps-zh/blob/cf8a7be86f0f81b787ca734b3f1c5dfe863530a9/APPS.md)共有 **263 款应用**。上游指应用的原项目。下表按收录的源码版本分类，每款只计一次，不计字体、渲染器和后台服务。

| 开发与汉化分工 | 款数 | 代表应用 |
| --- | ---: | --- |
| [我开发的应用](#我开发的应用) | 1 | 音乐封面背景 |
| [上游开发，我只做汉化](#我只做汉化的应用) | 160 | 车载相册、LocalSend 文件传输、Spotify Connect、F40 仪表、Meridian 地图仪表 |
| [上游自带简体中文](#上游自带简体中文的应用) | 75 | 换挡提示（Redline）、高德抬头显示增强、HiCar 车机互联、Cockpit+、RideBili |
| [上游已有部分中文，我补译菜单和提示](#上游已有部分中文的应用) | 15 | 动力仪表、M-Copilot、同步歌词（Testi） |
| [汉化并调整设置或兼容性](#汉化之外的调整) | 10 | 附近见闻、意大利加油站、TJM F30 仪表 |
| [上游语言支持待核实](#上游语言支持待核实) | 2 | Retro 复古仪表、CockpitTube |

## 我开发的应用

**[音乐封面背景](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/)** 在 Comfort 模式下把当前曲目的封面淡化后显示在 ID7 M 仪表右侧。歌名、进度条和小封面仍由原车显示。用 CarPlay 听歌时，无需开启导航。

功能默认关闭。安装配套组件后，请停车重启主机。切到 Comfort，用方向盘 BC 键选中音乐卡片，再勾选「在舒适模式显示封面背景」。背景浓度可选柔和、标准或浓郁，显示范围取决于仪表固件。

[安装与排查](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/README.md) · [第三方代码来源](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/SOURCE.json) · [基于 cluster-render 改造的渲染组件](sources/projects/zhanyce--mgu-apps-zh/native/cluster-comfort-art/)

## 我给上游应用增加的功能

这两款应用由 [robertnisipeanu](https://github.com/robertnisipeanu) 开发，上游已提供简体中文，计入下方的 75 款。

| 应用 | 我在本源增加的功能 |
| --- | --- |
| [地图仪表盘显示](sources/projects/robertnisipeanu--idrive-apps/apps/robertn_waze_cluster/)（[原项目](https://github.com/robertnisipeanu/idrive-apps)） | 在「常规」中增加「导航时显示 ///M3」开关。开启后，商店按需安装[徽标组件](sources/projects/robertnisipeanu--idrive-apps/native/cluster-guide-m3/)。CarPlay 导航时，仪表顶部显示车标，右侧保留原厂媒体卡片，换挡提示（Redline）继续显示 HUD 转向。 |
| [MGU Store](sources/projects/robertnisipeanu--mgu-store/apps/robertn_store/)（[原项目](https://github.com/robertnisipeanu/mgu-store)） | 删除 GitHub 来源后，商店会提示哪些已安装应用缺少来源，可从「来源」页重新添加。输入以 `/releases` 结尾的仓库地址可直接选择发布版本。 |

## 我只做汉化的应用

我保留原项目的功能，翻译车机菜单、设置和状态提示，并按需调整字体和排版。原项目仅有中文说明书、中文注释或通用按钮译文的应用也归在这里。

例如，车载相册、行车记录仪视频管理和 LocalSend 文件传输都由 [chyiz](https://github.com/chyiz) 开发。可查看[车载相册原版界面代码](https://github.com/chyiz/idrive7-picture-frame/blob/eb5eb9f783312b11090a86cd9531e60b3f7bc5ce/apps/picture_frame/ui_controller.js)和[本源的中文界面代码](sources/projects/chyiz--idrive7-picture-frame/apps/picture_frame/ui_controller.js)。

<details>
<summary>展开 160 款应用，点击应用名查看本仓库的译文</summary>

**驾驶（30 款）**

[换挡灯](sources/projects/pinguinooo--idrive7-apps/apps/adam_shiftlights/store-source.json#L7)、[赛道计圈](sources/projects/DimonPrograms--dimonprograms-apps/apps/dimon_track_mode/store-source.json#L7)、[绿灯提醒](sources/projects/alexp50--bmw-apps/apps/green_light_alert/store-source.json#L7)、[泊车距离](sources/projects/alexp50--bmw-apps/apps/parking_clearance/store-source.json#L7)、[节能驾驶教练](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/eco_coach/store-source.json#L8)、[乙醇含量监测](sources/projects/Alvis1337--mgu-ethanol/apps/alvis_ethanol/store-source.json#L8)、[TJM XtraBoost 监控](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/xtraboost_guard/store-source.json#L8)、[Aref 行车总览](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hub/store-source.json#L8)

[Aref 抬头显示](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hud/store-source.json#L8)、[C365 驾驶仪表](sources/projects/ivanivanov23022005-pixel--mgu-drive/apps/c365_drive/store-source.json#L8)、[驾驶模式显示](sources/projects/romeoatoyandeveloper--sakura-cluster/apps/drive_mode/store-source.json#L8)、[E85 燃料配比](sources/projects/Dante1243--dante-idrive-apps/apps/e85/store-source.json#L8)、[Flex Fuel 燃料数据](sources/projects/trnaslan--flexfuel-idrive8/apps/flex_fuel/store-source.json#L8)、[M340i 赛道仪表](sources/projects/JustG20--g20-sport-plus-cluster/apps/justg20_m340i_track/store-source.json#L8)、[M240i 赛道模式](sources/projects/juaneteavilan-spec--track-day-mode/apps/m240_track_day/store-source.json#L8)、[Proven 加速计时](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drag/store-source.json#L8)

[Proven 漂移记录](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drift/store-source.json#L8)、[Proven 暖机助手](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_warmup/store-source.json#L8)、[SWC 燃料数据](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_flex/store-source.json#L8)、[Eco Quest 节能驾驶](sources/projects/SzymonStach19--eco-quest/apps/szs_ecoquest/store-source.json#L8)、[SZS 发动机仪表](sources/projects/SzymonStach19--engine-gauges/apps/szs_engine/store-source.json#L8)、[X5 驾驶与行程](sources/projects/ahmad-abuzeineh--x5-mgu-companion/apps/x5_drive/store-source.json#L8)、[xDrive 模式管理](sources/projects/mazzahaker--idrive8-features/apps/mazzahaker_xdrive_remover/package/rhmiData/variantGroups/Common/texts/zh_CN.json)、[车机排气状态（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_exhaust/store-source.json#L8)

[车机路况面板（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_roadconditions/store-source.json#L8)、[驾驶风格教练](sources/projects/Nico1003--better-drive/apps/drive_coach/store-source.json#L10)、[用车记账](sources/projects/kazdenleo--mgu-car-expenses/apps/car_expenses/store-source.json#L8)、[F40 仪表（手动挡）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets/store-source.json#L35)、[F40 仪表（自动挡）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets_auto/store-source.json#L35)、[Meridian 地图仪表](sources/projects/Drake1804--meridian-cluster/apps/meridian_cluster/store-source.json#L47)

**诊断（17 款）**

[驾驶辅助状态](sources/projects/alexp50--bmw-apps/apps/adas_feature_probe/store-source.json#L7)、[车机接口目录](sources/projects/arefahmad--idrive7-apps/apps/aref_explorer/store-source.json#L7)、[轮胎设置](sources/projects/arefahmad--idrive7-apps/apps/aref_tires/store-source.json#L7)、[12 V 电池](sources/projects/DimonPrograms--dimonprograms-apps/apps/dimon_battery/store-source.json#L7)、[柴油颗粒捕集器](sources/projects/alexp50--bmw-apps/apps/dpf_monitor/store-source.json#L7)、[F44 交通标志诊断](sources/projects/benspa900--mon-vitals-idrive7/apps/f44_traffic_diag/store-source.json#L7)、[自动启停记录](sources/projects/alexp50--bmw-apps/apps/start_stop_insight/store-source.json#L7)、[胎压仪表](sources/projects/suhailpatel--id7-apps/apps/tyrewatch/store-source.json#L7)

[车辆健康](sources/projects/alexp50--bmw-apps/apps/vehicle_health/store-source.json#L7)、[xDrive 仪表](sources/projects/alexp50--bmw-apps/apps/xdrive_studio/store-source.json#L7)、[MGU 音频诊断](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_audio_diagnostics/store-source.json#L8)、[Adam 车机日志](sources/projects/pinguinooo--idrive7-apps/revisions/f61faf19b25b/apps/adam_carlogs/store-source.json#L8)、[远程启动诊断](sources/projects/NamelsMissing--mgu-apps-beta/apps/remote_start_diagnostics/store-source.json#L8)、[车辆数据总览](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/vehicle_data/store-source.json#L8)、[OBD 诊断桥接](sources/projects/arwin-cc--mgu-apps/apps/noahg_obdbridge/store-source.json#L8)、[灯光模块诊断](sources/projects/VladislavPenchev--mgu-light-inspector/apps/vgp_light_inspector/store-source.json#L8)

[汽油颗粒捕集器监测](sources/projects/KalinYorgov--idrive7_opf_app/apps/idrive7_opf_app/store-source.json#L8)

**座舱（56 款）**

[M Track 仪表](sources/projects/pinguinooo--idrive7-apps/apps/adam_mtrack/store-source.json#L7)、[氛围灯工作室](sources/projects/alexp50--bmw-apps/apps/ambient_studio_full/store-source.json#L7)、[仪表主题](sources/projects/bimmer-lab--apps/apps/cluster_themes/store-source.json#L7)、[HUD 显示设置](sources/projects/alexp50--bmw-apps/apps/drive_hud_full/store-source.json#L7)、[仪表摄像头](sources/projects/alexp50--bmw-apps/apps/front_camera_cluster/store-source.json#L7)、[G21 加热控制](sources/projects/NamelsMissing--mgu-apps/apps/g21_wheelheat/store-source.json#L7)、[HUD 小组件](sources/projects/bimmer-lab--apps/apps/idrive_hud_widgets/store-source.json#L7)、[后排舒适控制](sources/projects/alexp50--bmw-apps/apps/rear_comfort/store-source.json#L7)

[空气悬架](sources/projects/alexp50--bmw-apps/apps/ride_height/store-source.json#L7)、[HUD 挡位显示](sources/projects/RubenRios--GearHUD/apps/rubenrios_gearhud/store-source.json#L7)、[Vizualyse 仪表](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cluster/src/hmi-text.js)、[仪表布局](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_layouts/store-source.json#L7)、[仪表中央数据](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_centre/store-source.json#L7)、[仪表信息叠加](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_info/store-source.json#L7)、[AAR 仪表主题](sources/projects/alexarghir98--AAR/apps/aar_cluster_themes/store-source.json#L8)、[主动声浪](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/active_sound/store-source.json#L8)

[自定义仪表](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/custom_cluster/store-source.json#L8)、[G21 氛围灯](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/g21_ambient/store-source.json#L8)、[外部灯光展示](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/light_show/store-source.json#L8)、[Active Sound Drive](sources/projects/yarfer2021-prog--mgu-apps/apps/active_sound_drive/store-source.json#L8)、[仪表节日灯光](sources/projects/yarfer2021-prog--mgu-apps/apps/cristmas_cluster/store-source.json#L8)、[Horology 腕表仪表](sources/projects/SzymonStach19--horology-cluster/apps/szs_horology/store-source.json#L8)、[主动格栅控制](sources/projects/kokaonee--MGU-Apps/apps/ags_control/store-source.json#L8)、[转向侧向视图](sources/projects/M850i-amn--idrive7-apps/apps/amn_sideview/store-source.json#L8)

[TJM E39 M5 仪表](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/apex_dash/store-source.json#L8)、[Aref 座舱氛围灯](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_ambient/store-source.json#L8)、[远程启动空调设置](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_startclimate/store-source.json#L8)、[Zeiger 仪表主题](sources/projects/vucko-adv--apps/apps/zeiger/store-source.json#L8)、[座舱工具](sources/projects/alexp50--bmw-apps/revisions/30c9cdecf5e9/apps/cluster_light_keeper/store-source.json#L8)、[自定义 HUD](sources/projects/james10424--idrive7-custom/apps/custom_hud/store-source.json#L8)、[EVA 抬头显示](sources/projects/PenguinDukeYDAuto--idrive7-EVAHUD/apps/eva_hud/store-source.json#L8)、[F 系列仪表](sources/projects/p0nyque--mgu-custom-obd-indicators/apps/f_series_cluster/store-source.json#L8)

[Gotham 仪表](sources/projects/GothamMGU--gotham-community/apps/gotham_cluster/store-source.json#L8)、[氛围灯调色盘](sources/projects/T3RRORTOAST--ambient-colorwheel/apps/gs_ambient/store-source.json#L8)、[Hazway 仪表](sources/projects/inwoodharrison-cpu--Hazway-Cluster-/apps/hazway_cluster/store-source.json#L8)、[iX3 仪表主题](sources/projects/c3ms3n--ix3/apps/ix3_themes/store-source.json#L8)、[RideWatch 摄像头](sources/projects/JustAnotherPU--ridewatch/apps/jap_ridewatch/store-source.json#L8)、[KurdBimmer 仪表主题](sources/projects/Cloudys111--CLSTR/apps/kurdbimmer_themes/store-source.json#L8)、[闪灯设置](sources/projects/8g6487--mgu-apps/apps/light_flasher/store-source.json#L8)、[Home Assistant 车机面板](sources/projects/markoni1408--mgu-homeassistant/apps/mdev_homeassistant/store-source.json#L8)

[ARC 经典仪表](sources/projects/cruzen991--Cluster/apps/mx_classic_cluster/store-source.json#L8)、[G’s Dash 多主题仪表](sources/projects/KhiSpec--idrive7-apps/apps/ng_gsdash/store-source.json#L8)、[Ogni 灯光](sources/projects/sargsyanvlad--ogni/apps/ogni/store-source.json#L8)、[仪表组件编辑器](sources/projects/efzer1337-VP--idrive7-cluster/apps/owner_cluster_control/store-source.json#L8)、[Perea 仪表主题](sources/projects/alexpereap--pereaperformance-idrive7-apps/apps/perea_cluster_themes/store-source.json#L8)、[ROI 仪表主题](sources/projects/onurciner--roi-cluster/apps/roiteam_cluster_themes/store-source.json#L8)、[Samagotia 仪表主题](sources/projects/samagotia--idrive7/apps/samagotia_clusters/store-source.json#L8)、[SWC 仪表](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_cluster/store-source.json#L8)

[SZS M 徽标](sources/projects/SzymonStach19--m-logo-overlay/apps/szs_mlogo/store-source.json#L8)、[指示灯动画](sources/projects/VladislavPenchev--mgu-indicator-cinema/apps/vgp_indicator_cinema/store-source.json#L8)、[X5 驾驶仪表](sources/projects/ahmad-abuzeineh--x5-mgu-companion/apps/x5_cluster_themes/store-source.json#L8)、[OVER 9 放松场景](sources/projects/ytx9i--over9-sport/apps/over9_scenes/store-source.json#L8)、[Fit Viewer 行车录像](sources/projects/jmwhelan--Fitviewer/apps/fitviewer_dashcam/store-source.json#L8)、[行车温度叠加](sources/projects/metil31--idrive-apps/apps/drive_temps/store-source.json#L10)、[Kluster 飞行仪表主题](sources/projects/kittu5523--id7-cluster/apps/kluster/store-source.json#L10)、[座舱氛围灯](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_lights/store-source.json#L8)

**出行（11 款）**

[仪表导航卡片](sources/projects/tjmodsss--tjm-apps/apps/cluster_nav_card/store-source.json#L7)、[格鲁吉亚限速提示](sources/projects/hexlay--idrive7-custom-apps/apps/speed_limit/store-source.json#L7)、[Blitzer 道路提醒](sources/projects/vucko-adv--apps/apps/blitzer/store-source.json#L8)、[Blitzer 状态](sources/projects/NamelsMissing--mgu-apps-beta/apps/blitzer_status/store-source.json#L8)、[CarPlay 仪表投影](sources/projects/88994--mgu-apps/apps/carplay_cluster/store-source.json#L8)、[Samsung DeX 投屏](sources/projects/Zakh294--bmw-sugar-apps/apps/dex_drive/store-source.json#L8)、[道路摄像头提醒](sources/projects/Zakh294--bmw-sugar-apps/apps/speedcam_ua/store-source.json#L8)、[HP AirPlay](sources/projects/hubertpacholek--Bmw-airplay/apps/hp_airplay/store-source.json#L8)

[车机天气](sources/projects/chriskilagmail--bmw-weather-idrive7/apps/weather_bmw/store-source.json#L8)、[CarPlay 仪表地图开关](sources/projects/Brusk-eng--carplay-map-cluster/apps/carplay_map_toggle/src/control.js)、[JAP Waze 仪表版](sources/projects/JustAnotherPU--waze-hud/apps/jap_waze_cluster/src/waze_cluster_control.js)

**娱乐（27 款）**

[仪表歌词](sources/projects/NamelsMissing--mgu-apps/apps/cluster_lyrics/store-source.json#L7)、[西洋双陆棋](sources/projects/mistergahan--mgu-backgammon/apps/dk_backgammon/src/game.js)、[GIF 首页组件](sources/projects/NamelsMissing--mgu-apps/apps/gif_home/store-source.json#L7)、[Spotify Connect](sources/projects/hexlay--idrive7-custom-apps/apps/spotify/store-source.json#L7)、[Vizualyse 投屏](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cast/src/hmi-text.js)、[Moonlight 串流](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_moonlight/src/hmi-text.js)、[Steam 客户端](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_steam/src/hmi-text.js)、[音频均衡器](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/equalizer/store-source.json#L8)

[MGU 驻车游戏机](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_gamestation/store-source.json#L8)、[MGU 视频中心](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_video_hub/store-source.json#L8)、[CarPlay HUD 歌词](sources/projects/M850i-amn--idrive7-apps/apps/amn_hudlyrics/store-source.json#L8)、[驻车小游戏](sources/projects/NamelsMissing--mgu-apps-beta/apps/mgu_gamesnacks/store-source.json#L8)、[CarTube 驻车视频](sources/projects/TheoneLT83--CarTube/apps/cartube/store-source.json#L8)、[Half-Life 驻车启动器](sources/projects/clucraft--halflife-idrive/apps/clucraft_halflife/store-source.json#L8)、[Swarm Drive](sources/projects/clucraft--swarm-idrive/apps/clucraft_swarm/store-source.json#L8)、[Hazway 音乐](sources/projects/inwoodharrison-cpu--Hazway-Cluster-/apps/hazway_music/store-source.json#L8)

[Moonride 游戏串流](sources/projects/JustAnotherPU--moonride/apps/jap_moonride/store-source.json#L8)、[G’s Music 播放器](sources/projects/KhiSpec--idrive7-apps/apps/ng_spotify/store-source.json#L8)、[G’s TV 驻车播放器](sources/projects/KhiSpec--idrive7-apps/apps/ng_tv/store-source.json#L8)、[Penky G20 纸牌](sources/projects/solefir-org--penky_g20-mgu/apps/penky_g20/store-source.json#L8)、[驻车卡拉 OK](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_karaoke/store-source.json#L8)、[方块堆叠](sources/projects/mistergahan--mgu-backgammon/apps/dk_tetris/dk_tetris@0.1.1/rhmiData/variantGroups/Common/texts/zh_CN.json)、[M Arcade 驻车游戏](sources/projects/iAbadia--idrive-games/apps/iabadia_m_arcade/package-src/ui_draw.js)、[Park To Play 驻车控制台](sources/projects/cbcharlie--park-to-play/apps/parktoplay_console/src/screen.js)

[车机驻车视频（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_video/store-source.json#L8)、[OVER 9 反应测试](sources/projects/ytx9i--over9-sport/apps/over9_reaction/store-source.json#L8)、[车载相册](sources/projects/chyiz--idrive7-picture-frame/apps/picture_frame/locales/zh-CN.json)

**系统（19 款）**

[车载热点](sources/projects/alexp50--bmw-apps/apps/hotspot_studio/store-source.json#L7)、[资源监视器](sources/projects/JustAnotherPU--mgu-apps/apps/jap_sysmon/store-source.json#L7)、[车机浏览器](sources/projects/pllanaio--mgu-browser/apps/mgu_browser/store-source.json#L7)、[车载网络](sources/projects/alexp50--bmw-apps/apps/vehicle_network/store-source.json#L7)、[Vizualyse Chromium](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_chromium/src/hmi-text.js)、[MGU 存储查看器](sources/projects/BMWEnthusiastUK--mgu-storage-monitor/apps/ab_storage/store-source.json#L8)、[车机文件浏览器](sources/projects/kokaonee--MGU-Apps/apps/file_explorer/store-source.json#L8)、[应用管理器](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_apps/store-source.json#L8)

[MGU 首页应用入口](sources/projects/dorindumitras--mgu-widget-app/apps/dorin_mguhome/store-source.json#L8)、[BMW AI 助手](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/mgu_chatgpt_bridge/store-source.json#L8)、[车机任务管理器](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_tasks/store-source.json#L8)、[车机系统监测](sources/projects/angel-detailing--idrive7-ru/apps/sys_monitor/store-source.json#L8)、[G21 问候组件](sources/projects/thexozzz--idrive7-apps/apps/g21_hello/src/main.js)、[仪表显示测试](sources/projects/italomoraes--zelador-carro/apps/italo_telas_teste/package/rhmiData/variantGroups/Common/texts/zh_CN.json)、[Tailscale 配对二维码](sources/projects/marilykinson-glitch--mgu-tailscale-qr/apps/tailscale_qr/src/app.js)、[OVER 9 联系方式](sources/projects/ytx9i--over9-sport/apps/over9/store-source.json#L8)

[商店更新日志](sources/projects/alexp50--bmw-apps/revisions/9c407b6be77b/apps/alexp50_store_update_reader/store-source.json#L7)、[行车记录仪视频管理](sources/projects/chyiz--idrive7-dashcam-sender/apps/dashcam_sender/locales/zh-CN.json)、[LocalSend 文件传输](sources/projects/chyiz--mgu-localsend/apps/localsend/locales/zh-CN.json)

</details>

## 上游自带简体中文的应用

这些应用的原项目已经提供简体中文界面或针对该应用的中文语言包。例如，[高德抬头显示增强](https://github.com/HXYerror/bmw-amap-hud)和 [RideBili](https://github.com/SleepyK911/RideBili) 直接用中文编写界面，[换挡提示（Redline）](https://github.com/cauliflowermossgrape/idrive7-apps)等应用在构建时加载中文词库。

我负责整理和发布，按需校对术语、补译新增提示。部分版本需要在应用设置中选择简体中文。

<details>
<summary>展开 75 款应用，点击应用名查看上游中文资源</summary>

**驾驶（22 款）**

[制动测试](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L5)、[加速计时](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L6)、[虚拟马力机](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L4)、[加速度仪](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L7)、[换挡提示](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L3)、[加减速计时](https://github.com/giuseppesalatino-boop/mgu-apps/blob/1099eb25939b9f995f408ce3e110c30df263cad7/true-time/app/locales/zh-CN.json)、[暖机助手](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L8)、[Dimon 制动测试](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L5)

[Dimon 车辆仪表](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L2)、[Dimon 加速计时](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L6)、[Dimon 虚拟马力机](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L4)、[Dimon 电驱数据](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L10)、[Dimon G 值仪表](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L7)、[Dimon 发动机设置](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L838)、[Dimon 换挡提示](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L3)、[Dimon 暖机助手](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L8)

[Perea 乙醇燃料数据](https://github.com/alexpereap/pereaperformance-idrive7-apps/blob/d78239a80e047dbdf02331c13efeae89b9d4b2f9/kit/runtime/locales/zh-CN.json#L119)、[Woody 行程记录](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L411)、[Woody 起步计时](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_launch/zh-CN.json)、[Woody 暖机 HUD](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_warmhud/zh-CN.json)、[车机电驱数据（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_electric/zh-CN.json)、[xDrive 四驱数据](https://github.com/giuseppesalatino-boop/mgu-apps/blob/540a150fc0a9eb401e8c545ee6c18e931dd61033/xdrive-live-data/app/locales/zh-CN.json)

**诊断（18 款）**

[行车监测](https://github.com/arefahmad/idrive7-apps/blob/54cbce13692710f2cb5a6bd38457acf43ec08171/kit/runtime/locales/zh-CN.json#L757)、[增压仪表](https://github.com/giuseppesalatino-boop/mgu-apps/blob/540a150fc0a9eb401e8c545ee6c18e931dd61033/ecu-live-data/app/locales/zh-CN.json)、[车辆仪表](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L2)、[DPF 仪表](https://github.com/giuseppesalatino-boop/mgu-apps/blob/540a150fc0a9eb401e8c545ee6c18e931dd61033/dpf-monitoring/app/locales/zh-CN.json)、[故障码](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L9)、[eDrive 仪表](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L10)、[发动机配置](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L839)、[实时数据](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L1280)

[保养信息](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L11)、[ZF 8HP 变速箱](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L840)、[Dimon 故障码扫描](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L9)、[Dimon 实时数据](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L765)、[Dimon 保养信息](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L11)、[Dimon ZF 8HP 数据](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L839)、[颗粒捕集器监测](https://github.com/sas46/idrive7_dpf_app/blob/749631300837d24e3f25012652dd233f17e6eba8/translations/languages/CN.json)、[Woody 只读诊断](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_diag/zh-CN.json)

[车机数据记录（简中）](https://github.com/Paget96/Paget96-Garage/blob/04c993f7d3fdfee0e2962ebe6d6fc95542b2151d/kit/runtime/locales/apps/p96_datalog/zh-CN.json)、[车机健康面板（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_health/zh-CN.json)

**座舱（11 款）**

[氛围灯设置](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L1654)、[Cluster+ 仪表与抬头显示](https://github.com/chyiz/idrive7-cluster-plus/blob/d2a700aae3b8bf53efccd1226e72e15563c6177e/apps/cluster_metrics/locales/zh-CN.json)、[idv7lol 仪表](https://github.com/ALMSTRA/idv7lol/blob/1479c8feadf72d731c6b34781174ef741a1628a4/kit/runtime/locales/zh-CN.json#L1619)、[Shadow 仪表](https://github.com/leochao1212/eva-hud/blob/e276bdfa72b61c9aa05f4a482c0627c26840ede4/kit/runtime/locales/zh-CN.json#L1239)、[Woody 氛围灯](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_ambient/zh-CN.json)、[Woody 行车录像](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L366)、[Woody 智能家居](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L642)、[Woody 抬头显示](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_hud/zh-CN.json)

[车机抬头显示（简中）](https://github.com/Paget96/Paget96-Garage/blob/04c993f7d3fdfee0e2962ebe6d6fc95542b2151d/kit/runtime/locales/apps/p96_hud/zh-CN.json)、[车机灯光面板（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_lights/zh-CN.json)、[车机待机面板（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_standby/zh-CN.json)

**出行（10 款）**

[养护记录](https://github.com/arefahmad/idrive7-apps/blob/54cbce13692710f2cb5a6bd38457acf43ec08171/kit/runtime/locales/zh-CN.json#L756)、[预计到达时间](https://github.com/arefahmad/idrive7-apps/blob/51fc48560f77fe0e51e3030c3ab1a5c69cd0ed4e/kit/runtime/locales/zh-CN.json#L867)、[加油记录](https://github.com/dzooky/bmrmodz/blob/02081e0039c389e9cbaaee531c73e0bb3702f823/apps/spritmonitor/additional-locales.js#L6)、[Cockpit+ 驾驶舱增强](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/8459ae5f1b70a024cd96aac607f3f5432899b3e4/vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/locales/zh-CN.json#L3)、[地图仪表盘显示](https://github.com/robertnisipeanu/idrive-apps/blob/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/apps/robertn_waze_cluster/locales/zh-CN.json)、[BMW HUD 路线提示](https://github.com/bigfu-99/bmw-hud-nav/blob/e4eb1d2c5ff5b577db54862b6438ed7f4d614d31/src/hud_nav_app.js#L480)、[HiCar 车机互联](https://github.com/1031527554/id7HC/blob/3e1e43eab45cfa49bf9bf872a3ab4e8c1f7287a1/apps/hicar7_app/src/strings.zh.json)、[地区测速提示](https://github.com/istt1899/bmw-kaluga-cameras/blob/c3ce3e72c1b45c26f6af19fdc703f94631996d7b/apps/marku_kaluga_cameras/locales/zh-CN.json)

[Cockpit+ 全屏驾驶舱（hiawind 版）](https://github.com/hiawind/idrive7-cockpit-plus/blob/0d8d55b0a1a41bad7e12f825c2920089291d1568/vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/locales/zh-CN.json#L3)、[高德抬头显示增强](https://github.com/HXYerror/bmw-amap-hud/blob/8df504f2fd54da0d226929eac375745c3ee92aa9/store-packages/xu_amap_hud/src/xu_amap_hud.js#L1418)

**娱乐（6 款）**

[车载歌词](https://github.com/arefahmad/idrive7-apps/blob/51fc48560f77fe0e51e3030c3ab1a5c69cd0ed4e/kit/runtime/locales/zh-CN.json#L758)、[Freedoom](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L12)、[RideTube](https://github.com/JustAnotherPU/ridetube/blob/f84f2f4ddfc35680cebf9b2ad86dba14eb54b3e6/kit/runtime/locales/zh-CN.json#L3)、[Jellyfin 媒体客户端](https://github.com/leschi/mgu-media-client/blob/1bb0b898137baeff6ddde3280ce3a27295879bf1/kit/runtime/locales/zh-CN.json#L819)、[RideBili](https://github.com/SleepyK911/RideBili/blob/d6e849b1efa702b9f13380511bee271030efb129/apps/ride_bili/main.js#L294)、[IPTV 播放列表](https://github.com/giuseppesalatino-boop/mgu-apps/blob/6c764d97d6c5613ab0c06f55791bbabe98685f8e/iptv-m3u/apps/iptv_m3u/locales/zh-CN.json)

**系统（8 款）**

[MGU Store](https://github.com/robertnisipeanu/mgu-store/blob/5b367ff8b33caca82a00715eb9af537aa19e228d/apps/robertn_store/locales/zh-CN.json)、[系统监视器](https://github.com/hexlay/idrive7-system-monitor/blob/145ca1f72b1e3e13ea9b2fb33ab3300700378077/kit/runtime/locales/zh-CN.json#L1210)、[驾驶员配置管理](https://github.com/glnulled/bmw-apps/blob/5c528968bb133d6b6f3e228f3c198cd9684ecb8c/kit/runtime/locales/apps/glnulled_driver_profiles/zh-CN.json)、[Woody 开发 HUD](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_devhud/zh-CN.json)、[输入事件查看器](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_inputlab/zh-CN.json)、[Woody Link](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_link/zh-CN.json)、[屏幕校准工具](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L1181)、[BCS Asia 商店](https://github.com/bcs-asia/app-store/blob/e12b47367e77f5c975b3bdbe8aee6637aa18a3d1/apps/bcs_store/locales/zh-CN.json)

</details>

## 上游已有部分中文的应用

上游共用词库里已有部分中文提示，例如动力仪表的发动机读数说明、同步歌词（Testi）的播放状态。我在此基础上补译了各应用的菜单和提示。

<details>
<summary>展开 15 款应用，点击应用名查看上游已有的译文</summary>

**驾驶（9 款）**

[M-Copilot](https://github.com/hexlay/idrive7-custom-apps/blob/190168b5c6b6d1ef4c8ed7d566c3fda9abc0fe01/kit/runtime/locales/zh-CN.json#L664)、[行程电脑](https://github.com/alexp50/bmw-apps/blob/4fb5a5dba1ec7c6a57545ae935a14cb91a194d19/kit/runtime/locales/zh-CN.json#L503)、[ACR 性能面板](https://github.com/acrgroupja/Idrive7-rel/blob/7385622993fb2183e51a3beea682c10b8794eee9/kit/runtime/locales/zh-CN.json#L1724)、[Advokat 发动机设置](https://github.com/mlurker/bmw-idrive7-advokat/blob/a59dca42cddbba1f898195d904240f337264eed0/kit/runtime/locales/zh-CN.json#L988)、[M Drive 驾驶面板](https://github.com/ENJATZ/idrive7-apps/blob/aebd7039052945459aeb3da23e9544622d78475b/kit/runtime/locales/zh-CN.json#L989)、[NRP 发动机数据](https://github.com/Yaz210g/nrp-idrive-apps/blob/6f9dc9960a3f10a71936fba083abbafe554bfb31/kit/runtime/locales/zh-CN.json#L989)、[Proven 实时仪表](https://github.com/Provenperformancesolutions/proven-apps/blob/0241dca0f8c1d7dd7f38fb97a04c1b924ae1fa12/kit/runtime/locales/zh-CN.json#L81)、[QM Motorsport 赛道仪表](https://github.com/schnimo/qm-apps/blob/744941f926235fcbfe47e16be1e668b95e77bd47/kit/runtime/locales/zh-CN.json#L268)

[Smiley 性能仪表](https://github.com/dmyat/smiley/blob/00fe6037aab098ac0b8accbe795da099f2391516/kit/runtime/locales/zh-CN.json#L665)

**诊断（4 款）**

[动力仪表](https://github.com/pinguinooo/idrive7-apps/blob/660d132592dd32afcca9ee9325d7e481bfd39f06/kit/runtime/locales/zh-CN.json#L268)、[Mon Vitals](https://github.com/benspa900/mon-vitals-idrive7/blob/c4866d566e73f8a9778dcbb2c04467bbb0da7ac0/kit/runtime/locales/zh-CN.json#L269)、[elDrive 充电仪表](https://github.com/beele/eldrive/blob/64d66ce6e0c89567b443c8715bab3675a0286a65/kit/runtime/locales/zh-CN.json#L808)、[车辆遥测](https://github.com/alexp50/bmw-apps/blob/4fb5a5dba1ec7c6a57545ae935a14cb91a194d19/kit/runtime/locales/zh-CN.json#L267)

**座舱（1 款）**

[Cockpit 综合面板](https://github.com/snorkmitzumi/idrive-apps/blob/37f6dc4a82a42117ef9d9a693b196c21b5b96586/kit/runtime/locales/zh-CN.json#L81)

**娱乐（1 款）**

[同步歌词（Testi）](https://github.com/massilucio97-eng/idrive7-apps/blob/d7f72eea57bc730275db7f4ff2e4a17aebb5ee67/lyrics/kit/runtime/locales/zh-CN.json#L838)

</details>

## 汉化之外的调整

这 10 款应用由上游开发。除了翻译界面，我还调整了默认设置，或修复了特定版本的启动问题。

| 应用 | 本源的调整 |
| --- | --- |
| [附近见闻](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_nearby/) | 使用中文百科和中文朗读。联网搜索和在线朗读默认关闭。 |
| [意大利加油站](sources/projects/massilucio97-eng--idrive7-apps/apps/mas_carburante/) | 默认关闭手机定位、手机通知、氛围灯闪烁提醒和月报。 |
| [仪表挡位叠加](sources/projects/openringlabs--m-apps/apps/gear_overlay/) | 移除随主机自动启动的设置。 |
| [TJM F30 仪表](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/f30_cluster/)、[TJM 仪表主题](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/zekai_cluster_themes/) | 缺少语言、驾驶员配置或联网封面模块时，仍能使用基础仪表。 |
| [Chepa 赛道仪表](sources/projects/bord-web--chepa-racing/apps/chepa_racing/) | 兼容旧版运行库的「全部停止」操作。 |
| [电动车充电曲线](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_charge/)、[电动车能效助手](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_coach/)、[电池预调节状态](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_precond/)、[能量回收数据](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_regen/) | 打包时补齐启动所需的上游公共模块。 |

此外，[DPF 仪表](sources/projects/giuseppesalatino-boop--mgu-apps/dpf-monitoring/app/) 和 [车机数据记录（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_datalog/) 也移除了随主机自动启动的设置。这两款上游已有简体中文，计入上方的 75 款。

## 上游语言支持待核实

[Retro 复古仪表](sources/projects/m1abramyan--m1cluster/apps/manuk_retro_cluster/store-source.json#L8) 和 [CockpitTube](sources/projects/onurciner--bmw-id-cockpit-tube/apps/onur_bmw_id_cockpit_tube/store-source.json#L8) 都保留了本源的翻译文件。两个原项目的对应提交目前无法访问，暂时无法确认原版提供了哪些简体中文界面。

<a name="添加软件源"></a>

## 在车机中添加来源

请先确认车机已安装 [MGU Store](https://github.com/robertnisipeanu/mgu-store) 并能访问 GitHub。以下操作请在停车后进行。

### 应用源

在 MGU Store 打开「来源 → 添加来源」，输入仓库名。

```text
zhanyce/mgu-apps-zh
```

出现渠道选择时，选 **发布版本（Releases）**。也可以直接输入发布地址。

```text
https://github.com/zhanyce/mgu-apps-zh/releases
```

如果商店直接添加成功，返回「来源」，确认列表里有独立的 `zhanyce/mgu-apps-zh`。

### 运行组件源

部分应用还需要 Python、仪表渲染器或媒体服务。在「来源 → 添加来源」中另加下面的地址。

```text
https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/catalog.json
```

如果商店里只能看到工具，请检查是否已单独添加[应用源](#应用源)。

### 安装和更新

1. 打开「设置 → 立即检查」，刷新来源。
2. 在商店中确认应用名称、来源和版本，安装或更新应用及所需组件。
3. 如果商店提示重启，请在停车后重启主机。

升级本源的 MGU Store 前，请先检查以下组件。

- **0.9.65 及以上版本**需要先刷新运行组件源并安装「商店语言字体」，否则商店图形界面会回退到英文。
- **0.9.66 及以上版本**还需要「商店保护」。若其他商店替换了 MGU Store 的更新或部署工具，该组件会在车机下次启动时恢复原版。使用多个商店时，请先确认它们能共用原版工具。

## 兼容性说明

- **音乐封面背景与导航徽标**需要标准版 ID7 仪表盘渲染器 `cluster-render` 0.11.0。首次安装配套组件后，请停车重启主机。导航徽标的设置步骤见 [M3 导航徽标说明](sources/projects/robertnisipeanu--idrive-apps/native/cluster-guide-m3/)。
- **Cockpit+** 使用专用渲染器。请在 [Hyperionism 版](sources/projects/Hyperionism--idrive7-cockpit-plus/)和 [hiawind 版](sources/projects/hiawind--idrive7-cockpit-plus/)中选一个，并添加 [Cockpit+ 专用运行组件源](https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/cockpit-plus/catalog.json)。
- **高德抬头显示增强**适用于配有原厂 HUD 的 ID7，支持 CarPlay 高德地图全屏和分屏。先从运行组件源安装「高德 CarPlay HUD 引擎」0.8.3。引擎随车机启动，超速氛围灯提醒默认开启。截图和诊断日志默认关闭，开启任一项都可能将行车数据写入可写 U 盘。旧版 0.8.0 即使关闭诊断日志也可能记录行车数据。
- **F40 仪表**分为[手动挡](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets/)和[自动挡](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets_auto/)。请按变速箱类型选择一个版本，停车后再切换仪表样式。

车辆的 iDrive 版本、固件、硬件和地区配置都会影响实际可用功能。部分应用的手机页面和后台服务仍使用原项目语言。

## 上游仓库与收录应用

索引按[应用清单](data/apps.json)中的项目地址分组，包含 127 个外部仓库和本仓库。展开后可按应用名或仓库所有者查找源码。

<details>
<summary>按仓库查看完整源码索引</summary>

<!-- upstream-table:start -->

下表列出 128 个上游仓库及本合集收录的 263 款应用。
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
| [alexbxl666/f40-cluster-widgets](https://github.com/alexbxl666/f40-cluster-widgets) | 2 | [F40 仪表（手动挡）（F40 Widgets）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets/)、[F40 仪表（自动挡）（F40 Widgets Auto）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets_auto/) |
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
| [Drake1804/meridian-cluster](https://github.com/Drake1804/meridian-cluster) | 1 | [Meridian 地图仪表](sources/projects/Drake1804--meridian-cluster/apps/meridian_cluster/) |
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
| [HXYerror/bmw-amap-hud](https://github.com/HXYerror/bmw-amap-hud) | 1 | [高德抬头显示增强](sources/projects/HXYerror--bmw-amap-hud/apps/xu_amap_hud/) |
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
| [zhanyce/mgu-apps-zh](https://github.com/zhanyce/mgu-apps-zh) | 1 | [音乐封面背景](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/) |

<!-- upstream-table:end -->

</details>

## 来源与许可

原作者、许可证和第三方声明随源码保留。[应用清单](data/apps.json)中的 `project` 指向原仓库，`source` 指向收录版本。各应用或项目目录下的 `SOURCE.json` 记录了代码来源。

- [音乐封面背景](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/)采用 [GPL-3.0-or-later](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/LICENSE)，所用第三方代码见 [NOTICE](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/NOTICE)。
- 其他应用、运行组件、字体及翻译资源沿用各自的许可证，详见[许可文件](licenses/)及项目目录。
- 本仓库的应用目录、构建工具和发布脚本采用 [MIT 许可证](LICENSE)。

早期部分中文适配参考过小白仓库。现在从原项目同步源码，构建和下载均不依赖该仓库。应用界面不展示推广署名。

## 发布方式

日常安装推荐 **Releases**。GitHub Actions 构建并校验安装包，发布批次按 `vYYYY.MM.DD.N` 编号，同一天的批次依次递增。选择 **main** 分支时，车机根据源码和配置进行构建。

标为 `build: unit` 的应用由车机使用本地环境构建。仓库和发布包均不包含 BMW 私有的 `oap-sdk`，依赖该 SDK 的应用需要车机已有的授权环境。

## 参与维护

推荐应用时请提供原项目地址、许可证、支持的 iDrive 版本和运行依赖。新增应用或升级上游版本时，请核对原版界面、语言资源和本源改动，更新本页的分类与数量。下方命令会刷新源码索引和 [APPS.md](APPS.md)，保留人工整理的分类。

```sh
python3 tools/build.py index
python3 tools/build.py check
python3 tools/check_source_repo.py
npm ci --prefix tools/catalog --ignore-scripts --no-audit --no-fund
python3 tools/catalog/test_modules.py
python3 tools/catalog/test_catalog.py
python3 tools/catalog/test_someip.py
```

构建环境、发布流程和恢复步骤见[维护指南](docs/releases.md)和[目录构建说明](tools/catalog/README.md)。

## 反馈

请在 [Issues](https://github.com/zhanyce/mgu-apps-zh/issues) 提供应用名称、版本、车机型号、应用来源和报错信息。反馈翻译问题时，请附上菜单路径或截图。更正作者或中文来源时，请附上对应的原项目链接。
