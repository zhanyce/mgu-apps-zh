# <img src="site/assets/mark.svg" width="40" alt=""> BMW iDrive 7 中文应用源

通过 [MGU Store](https://github.com/robertnisipeanu/mgu-store) 在车机上安装和更新中文应用。所有应用免费开源，保留原作者、项目地址和许可信息。

**[打开中文应用中心](https://zhanyce.github.io/mgu-apps-zh/)**　·　[应用清单](APPS.md)　·　[添加应用源](#在车机中添加来源)　·　[兼容性说明](#兼容性说明)　·　[常见问题](#常见问题)　·　[最近更新](https://github.com/zhanyce/mgu-apps-zh/releases/latest)　·　[反馈问题](https://github.com/zhanyce/mgu-apps-zh/issues)

<a name="添加软件源"></a>
<a name="应用源"></a>

## 在车机中添加来源

1. 停车后，打开车机上的 [MGU Store](https://github.com/robertnisipeanu/mgu-store)，确认车机能访问 GitHub。
2. 在 **设置 → 主机信息** 中核对系统和固件。iDrive 7 对应 ID7，iDrive 8 对应 ID8。
3. 打开 **来源 → 添加来源**，输入下方仓库名。需要选择渠道时，选 **发布版本（Releases）**。

```text
zhanyce/mgu-apps-zh
```

选择 **设置 → 立即检查**。回到应用商店，按名称找到应用，核对版本和[兼容性](#兼容性说明)，再按商店提示安装。已有旧版时，在 **已安装** 中打开对应应用单独更新。

<details>
<summary>提示缺少 Python、安装部署组件或标准版仪表盘渲染器</summary>

在「来源 → 添加来源」中单独添加标准运行组件源，然后刷新商店。

```text
https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/catalog.json
```

使用 Cockpit+ 前，请查看[专用组件和版本选择说明](#兼容性说明)。

</details>

<details>
<summary>商店里只有工具，或显示 0 个组件</summary>

只添加运行组件源时，商店里只有工具。请确认「来源」中有单独的 `zhanyce/mgu-apps-zh`。如果无法识别仓库名，可以改用发布地址。

```text
https://github.com/zhanyce/mgu-apps-zh/releases
```

如果刷新后仍显示 0 个组件，请检查车机网络能否访问 GitHub 和 `raw.githubusercontent.com`。使用手机热点时，先核对[手机共享和商店代理设置](#手机热点代理)。遇到 `ECONNRESET` 时可参考 [Issue #2](https://github.com/zhanyce/mgu-apps-zh/issues/2)。

</details>

<details>
<summary>升级 MGU Store 前需要哪些组件</summary>

升级前，请先刷新标准运行组件源。

- **0.9.65 起**，先安装「商店语言字体」，否则商店图形界面会回退到英文。
- **0.9.66 起**，还需要「商店保护」。如果其他商店替换了更新或部署工具，该组件会在下次启动车机时恢复原版。使用多个商店时，请先确认它们能共用原版工具。

</details>

## 精选应用

<table>
  <tr>
    <td width="25%" align="center"><a href="sources/projects/AnamRaz--bmwApps/apps/bmw_cluster/"><img src="sources/projects/AnamRaz--bmwApps/apps/bmw_cluster/icon.png" width="52" alt=""><br>BMW 组合仪表</a></td>
    <td width="25%" align="center"><a href="sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/README.md"><img src="sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/icon.png" width="52" alt=""><br>音乐封面背景</a></td>
    <td width="25%" align="center"><a href="sources/projects/robertnisipeanu--idrive-apps/apps/robertn_waze_cluster/README.md"><img src="sources/projects/robertnisipeanu--idrive-apps/apps/robertn_waze_cluster/package/rhmiData/variantGroups/Common/images/robertn_waze_cluster_icon.png" width="52" alt=""><br>地图仪表盘显示</a></td>
    <td width="25%" align="center"><a href="sources/projects/cauliflowermossgrape--idrive7-apps/apps/ambient_config/"><img src="sources/projects/cauliflowermossgrape--idrive7-apps/apps/ambient_config/icon.png" width="52" alt=""><br>氛围灯设置</a></td>
  </tr>
  <tr>
    <td width="25%" align="center"><a href="sources/projects/cauliflowermossgrape--idrive7-apps/apps/redline/README.md"><img src="sources/projects/cauliflowermossgrape--idrive7-apps/apps/redline/icon.png" width="52" alt=""><br>换挡提示</a></td>
    <td width="25%" align="center"><a href="sources/projects/chyiz--idrive7-picture-frame/apps/picture_frame/"><img src="sources/projects/chyiz--idrive7-picture-frame/apps/picture_frame/icon.png" width="52" alt=""><br>车载相册</a></td>
    <td width="25%" align="center"><a href="sources/projects/chyiz--mgu-localsend/apps/localsend/"><img src="sources/projects/chyiz--mgu-localsend/apps/localsend/icon.png" width="52" alt=""><br>LocalSend</a></td>
    <td width="25%" align="center"><a href="sources/projects/hexlay--idrive7-custom-apps/apps/spotify/"><img src="sources/projects/hexlay--idrive7-custom-apps/apps/spotify/icon.png" width="52" alt=""><br>Spotify Connect</a></td>
  </tr>
</table>

按类别浏览　[驾驶](APPS.md#驾驶) · [座舱](APPS.md#座舱) · [出行](APPS.md#出行) · [娱乐](APPS.md#娱乐) · [诊断](APPS.md#诊断) · [系统](APPS.md#系统)

在[应用目录](APPS.md)中可以搜索中文名、应用原名、作者或仓库名。中文适配情况见[应用来源](#应用来源)。安装仪表主题、Cockpit+ 或高德抬头显示增强前，请先看[兼容性说明](#兼容性说明)。

<a name="收录范围"></a>
<a name="应用作者与中文来源"></a>

## 应用来源

<details>
<summary><strong>原创应用</strong> · 音乐封面背景（zhanyce）</summary>

[音乐封面背景](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/) 由 [zhanyce](https://github.com/zhanyce) 开发。在 Comfort 模式下，ID7 M 仪表右侧显示当前曲目的淡色封面，原厂音乐卡片、歌名和播放进度保持不变。用 CarPlay 听歌时无需开启导航。

安装后请停车重启主机，切换到 Comfort，用方向盘 BC 键选中音乐卡片，再勾选「在舒适模式显示封面背景」。

[安装与排查](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/README.md) · [渲染组件](sources/projects/zhanyce--mgu-apps-zh/native/cluster-comfort-art/) · [第三方代码来源](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/SOURCE.json)

</details>

<details>
<summary><strong>社区应用汉化</strong> · 车载相册、LocalSend、Spotify Connect、F40 仪表等</summary>

这些应用由社区开发。本仓库仅做汉化，翻译菜单、设置和提示，按需调整中文字体和排版。点击应用名可查看译文。

**驾驶**

[换挡灯](sources/projects/pinguinooo--idrive7-apps/apps/adam_shiftlights/store-source.json#L7)、[赛道计圈](sources/projects/DimonPrograms--dimonprograms-apps/apps/dimon_track_mode/store-source.json#L7)、[绿灯提醒](sources/projects/alexp50--bmw-apps/apps/green_light_alert/store-source.json#L7)、[泊车距离](sources/projects/alexp50--bmw-apps/apps/parking_clearance/store-source.json#L7)、[节能驾驶教练](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/eco_coach/store-source.json#L8)、[乙醇含量监测](sources/projects/Alvis1337--mgu-ethanol/apps/alvis_ethanol/store-source.json#L8)、[TJM XtraBoost 监控](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/xtraboost_guard/store-source.json#L8)、[Aref 行车总览](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hub/store-source.json#L8)

[M Power 动力仪表](sources/projects/KKJatt--M-Power/apps/m_power/store-source.json#L40)、[ARCANA 仪表配色](sources/projects/alexbxl666--arcana/apps/arcana/store-source.json#L37)、[M550i 午夜双表盘](sources/projects/tkdwns75757272-debug--m550-midnight/apps/m550_midnight/store-source.json#L34)、[Aref 抬头显示](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hud/store-source.json#L8)、[C365 驾驶仪表](sources/projects/ivanivanov23022005-pixel--mgu-drive/apps/c365_drive/store-source.json#L8)、[驾驶模式显示](sources/projects/romeoatoyandeveloper--sakura-cluster/apps/drive_mode/store-source.json#L8)、[E85 燃料配比](sources/projects/Dante1243--dante-idrive-apps/apps/e85/store-source.json#L8)、[Flex Fuel 燃料数据](sources/projects/trnaslan--flexfuel-idrive8/apps/flex_fuel/store-source.json#L8)、[M340i 赛道仪表](sources/projects/JustG20--g20-sport-plus-cluster/apps/justg20_m340i_track/store-source.json#L8)、[M240i 赛道模式](sources/projects/juaneteavilan-spec--track-day-mode/apps/m240_track_day/store-source.json#L8)、[Proven 加速计时](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drag/store-source.json#L8)

[Proven 漂移记录](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drift/store-source.json#L8)、[Proven 暖机助手](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_warmup/store-source.json#L8)、[SWC 燃料数据](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_flex/store-source.json#L8)、[Eco Quest 节能驾驶](sources/projects/SzymonStach19--eco-quest/apps/szs_ecoquest/store-source.json#L8)、[SZS 发动机仪表](sources/projects/SzymonStach19--engine-gauges/apps/szs_engine/store-source.json#L8)、[X5 驾驶与行程](sources/projects/ahmad-abuzeineh--x5-mgu-companion/apps/x5_drive/store-source.json#L8)、[xDrive 模式管理](sources/projects/mazzahaker--idrive8-features/apps/mazzahaker_xdrive_remover/package/rhmiData/variantGroups/Common/texts/zh_CN.json)、[车机排气状态（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_exhaust/store-source.json#L8)

[车机路况面板（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_roadconditions/store-source.json#L8)、[驾驶风格教练](sources/projects/Nico1003--better-drive/apps/drive_coach/store-source.json#L10)、[用车记账](sources/projects/kazdenleo--mgu-car-expenses/apps/car_expenses/store-source.json#L8)、[F40 仪表（手动挡）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets/store-source.json#L35)、[F40 仪表（自动挡）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets_auto/store-source.json#L35)、[Meridian 地图仪表](sources/projects/Drake1804--meridian-cluster/apps/meridian_cluster/store-source.json#L47)、[BMW 组合仪表](sources/projects/AnamRaz--bmwApps/apps/bmw_cluster/store-source.json#L41)

**诊断**

[驾驶辅助状态](sources/projects/alexp50--bmw-apps/apps/adas_feature_probe/store-source.json#L7)、[车机接口目录](sources/projects/arefahmad--idrive7-apps/apps/aref_explorer/store-source.json#L7)、[轮胎设置](sources/projects/arefahmad--idrive7-apps/apps/aref_tires/store-source.json#L7)、[12 V 电池](sources/projects/DimonPrograms--dimonprograms-apps/apps/dimon_battery/store-source.json#L7)、[柴油颗粒捕集器](sources/projects/alexp50--bmw-apps/apps/dpf_monitor/store-source.json#L7)、[F44 交通标志诊断](sources/projects/benspa900--mon-vitals-idrive7/apps/f44_traffic_diag/store-source.json#L7)、[自动启停记录](sources/projects/alexp50--bmw-apps/apps/start_stop_insight/store-source.json#L7)、[胎压仪表](sources/projects/suhailpatel--id7-apps/apps/tyrewatch/store-source.json#L7)

[车辆健康](sources/projects/alexp50--bmw-apps/apps/vehicle_health/store-source.json#L7)、[xDrive 仪表](sources/projects/alexp50--bmw-apps/apps/xdrive_studio/store-source.json#L7)、[MGU 音频诊断](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_audio_diagnostics/store-source.json#L8)、[Adam 车机日志](sources/projects/pinguinooo--idrive7-apps/revisions/f61faf19b25b/apps/adam_carlogs/store-source.json#L8)、[远程启动诊断](sources/projects/NamelsMissing--mgu-apps-beta/apps/remote_start_diagnostics/store-source.json#L8)、[车辆数据总览](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/vehicle_data/store-source.json#L8)、[OBD 诊断桥接](sources/projects/arwin-cc--mgu-apps/apps/noahg_obdbridge/store-source.json#L8)、[灯光模块诊断](sources/projects/VladislavPenchev--mgu-light-inspector/apps/vgp_light_inspector/store-source.json#L8)

[汽油颗粒捕集器监测](sources/projects/KalinYorgov--idrive7_opf_app/apps/idrive7_opf_app/store-source.json#L8)

**座舱**

[M Track 仪表](sources/projects/pinguinooo--idrive7-apps/apps/adam_mtrack/store-source.json#L7)、[氛围灯工作室](sources/projects/alexp50--bmw-apps/apps/ambient_studio_full/store-source.json#L7)、[仪表主题](sources/projects/bimmer-lab--apps/apps/cluster_themes/store-source.json#L7)、[HUD 显示设置](sources/projects/alexp50--bmw-apps/apps/drive_hud_full/store-source.json#L7)、[仪表摄像头](sources/projects/alexp50--bmw-apps/apps/front_camera_cluster/store-source.json#L7)、[G21 加热控制](sources/projects/NamelsMissing--mgu-apps/apps/g21_wheelheat/store-source.json#L7)、[HUD 小组件](sources/projects/bimmer-lab--apps/apps/idrive_hud_widgets/store-source.json#L7)、[后排舒适控制](sources/projects/alexp50--bmw-apps/apps/rear_comfort/store-source.json#L7)

[空气悬架](sources/projects/alexp50--bmw-apps/apps/ride_height/store-source.json#L7)、[HUD 挡位显示](sources/projects/RubenRios--GearHUD/apps/rubenrios_gearhud/store-source.json#L7)、[Vizualyse 仪表](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cluster/src/hmi-text.js)、[仪表布局](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_layouts/store-source.json#L7)、[仪表中央数据](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_centre/store-source.json#L7)、[仪表信息叠加](sources/projects/eroobeeroo--idrive7-cluster-info/apps/cluster_info/store-source.json#L7)、[AAR 仪表主题](sources/projects/alexarghir98--AAR/apps/aar_cluster_themes/store-source.json#L8)、[主动声浪](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/active_sound/store-source.json#L8)

[自定义仪表](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/custom_cluster/store-source.json#L8)、[G21 氛围灯](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/g21_ambient/store-source.json#L8)、[外部灯光展示](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/light_show/store-source.json#L8)、[Active Sound Drive](sources/projects/yarfer2021-prog--mgu-apps/apps/active_sound_drive/store-source.json#L8)、[仪表节日灯光](sources/projects/yarfer2021-prog--mgu-apps/apps/cristmas_cluster/store-source.json#L8)、[Horology 腕表仪表](sources/projects/SzymonStach19--horology-cluster/apps/szs_horology/store-source.json#L8)、[主动格栅控制](sources/projects/kokaonee--MGU-Apps/apps/ags_control/store-source.json#L8)、[转向侧向视图](sources/projects/M850i-amn--idrive7-apps/apps/amn_sideview/store-source.json#L8)

[TJM E39 M5 仪表](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/apex_dash/store-source.json#L8)、[Aref 座舱氛围灯](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_ambient/store-source.json#L8)、[远程启动空调设置](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_startclimate/store-source.json#L8)、[Zeiger 仪表主题](sources/projects/vucko-adv--apps/apps/zeiger/store-source.json#L8)、[座舱工具](sources/projects/alexp50--bmw-apps/revisions/30c9cdecf5e9/apps/cluster_light_keeper/store-source.json#L8)、[自定义 HUD](sources/projects/james10424--idrive7-custom/apps/custom_hud/store-source.json#L8)、[EVA 抬头显示](sources/projects/PenguinDukeYDAuto--idrive7-EVAHUD/apps/eva_hud/store-source.json#L8)、[F 系列仪表](sources/projects/p0nyque--mgu-custom-obd-indicators/apps/f_series_cluster/store-source.json#L8)

[Gotham 仪表](sources/projects/GothamMGU--gotham-community/apps/gotham_cluster/store-source.json#L8)、[氛围灯调色盘](sources/projects/T3RRORTOAST--ambient-colorwheel/apps/gs_ambient/store-source.json#L8)、[Hazway 仪表](sources/projects/inwoodharrison-cpu--Hazway-Cluster-/apps/hazway_cluster/store-source.json#L8)、[iX3 仪表主题](sources/projects/c3ms3n--ix3/apps/ix3_themes/store-source.json#L8)、[RideWatch 摄像头](sources/projects/JustAnotherPU--ridewatch/apps/jap_ridewatch/store-source.json#L8)、[KurdBimmer 仪表主题](sources/projects/Cloudys111--CLSTR/apps/kurdbimmer_themes/store-source.json#L8)、[闪灯设置](sources/projects/8g6487--mgu-apps/apps/light_flasher/store-source.json#L8)、[Home Assistant 车机面板](sources/projects/markoni1408--mgu-homeassistant/apps/mdev_homeassistant/store-source.json#L8)

[ARC 经典仪表](sources/projects/cruzen991--Cluster/apps/mx_classic_cluster/store-source.json#L8)、[G’s Dash 多主题仪表](sources/projects/KhiSpec--idrive7-apps/apps/ng_gsdash/store-source.json#L8)、[Ogni 灯光](sources/projects/sargsyanvlad--ogni/apps/ogni/store-source.json#L8)、[仪表组件编辑器](sources/projects/efzer1337-VP--idrive7-cluster/apps/owner_cluster_control/store-source.json#L8)、[Perea 仪表主题](sources/projects/alexpereap--pereaperformance-idrive7-apps/apps/perea_cluster_themes/store-source.json#L8)、[ROI 仪表主题](sources/projects/onurciner--roi-cluster/apps/roiteam_cluster_themes/store-source.json#L8)、[Samagotia 仪表主题](sources/projects/samagotia--idrive7/apps/samagotia_clusters/store-source.json#L8)、[SWC 仪表](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_cluster/store-source.json#L8)

[SZS M 徽标](sources/projects/SzymonStach19--m-logo-overlay/apps/szs_mlogo/store-source.json#L8)、[指示灯动画](sources/projects/VladislavPenchev--mgu-indicator-cinema/apps/vgp_indicator_cinema/store-source.json#L8)、[X5 驾驶仪表](sources/projects/ahmad-abuzeineh--x5-mgu-companion/apps/x5_cluster_themes/store-source.json#L8)、[OVER 9 放松场景](sources/projects/ytx9i--over9-sport/apps/over9_scenes/store-source.json#L8)、[Fit Viewer 行车录像](sources/projects/jmwhelan--Fitviewer/apps/fitviewer_dashcam/store-source.json#L8)、[行车温度叠加](sources/projects/metil31--idrive-apps/apps/drive_temps/store-source.json#L10)、[Kluster 飞行仪表主题](sources/projects/kittu5523--id7-cluster/apps/kluster/store-source.json#L10)、[座舱氛围灯](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_lights/store-source.json#L8)

**出行**

[仪表导航卡片](sources/projects/tjmodsss--tjm-apps/apps/cluster_nav_card/store-source.json#L7)、[格鲁吉亚限速提示](sources/projects/hexlay--idrive7-custom-apps/apps/speed_limit/store-source.json#L7)、[Blitzer 道路提醒](sources/projects/vucko-adv--apps/apps/blitzer/store-source.json#L8)、[Blitzer 状态](sources/projects/NamelsMissing--mgu-apps-beta/apps/blitzer_status/store-source.json#L8)、[CarPlay 仪表投影](sources/projects/88994--mgu-apps/apps/carplay_cluster/store-source.json#L8)、[Samsung DeX 投屏](sources/projects/Zakh294--bmw-sugar-apps/apps/dex_drive/store-source.json#L8)、[道路摄像头提醒](sources/projects/Zakh294--bmw-sugar-apps/apps/speedcam_ua/store-source.json#L8)、[HP AirPlay](sources/projects/hubertpacholek--Bmw-airplay/apps/hp_airplay/store-source.json#L8)

[车机天气](sources/projects/chriskilagmail--bmw-weather-idrive7/apps/weather_bmw/store-source.json#L8)、[CarPlay 仪表地图开关](sources/projects/Brusk-eng--carplay-map-cluster/apps/carplay_map_toggle/src/control.js)、[JAP Waze 仪表版](sources/projects/JustAnotherPU--waze-hud/apps/jap_waze_cluster/src/waze_cluster_control.js)

**娱乐**

[仪表歌词](sources/projects/NamelsMissing--mgu-apps/apps/cluster_lyrics/store-source.json#L7)、[西洋双陆棋](sources/projects/mistergahan--mgu-backgammon/apps/dk_backgammon/src/game.js)、[GIF 首页组件](sources/projects/NamelsMissing--mgu-apps/apps/gif_home/store-source.json#L7)、[Spotify Connect](sources/projects/hexlay--idrive7-custom-apps/apps/spotify/store-source.json#L7)、[Vizualyse 投屏](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cast/src/hmi-text.js)、[Moonlight 串流](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_moonlight/src/hmi-text.js)、[Steam 客户端](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_steam/src/hmi-text.js)、[音频均衡器](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/equalizer/store-source.json#L8)

[MGU 驻车游戏机](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_gamestation/store-source.json#L8)、[MGU 视频中心](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_video_hub/store-source.json#L8)、[CarPlay HUD 歌词](sources/projects/M850i-amn--idrive7-apps/apps/amn_hudlyrics/store-source.json#L8)、[驻车小游戏](sources/projects/NamelsMissing--mgu-apps-beta/apps/mgu_gamesnacks/store-source.json#L8)、[CarTube 驻车视频](sources/projects/TheoneLT83--CarTube/apps/cartube/store-source.json#L8)、[Half-Life 驻车启动器](sources/projects/clucraft--halflife-idrive/apps/clucraft_halflife/store-source.json#L8)、[Swarm Drive](sources/projects/clucraft--swarm-idrive/apps/clucraft_swarm/store-source.json#L8)、[Hazway 音乐](sources/projects/inwoodharrison-cpu--Hazway-Cluster-/apps/hazway_music/store-source.json#L8)

[Moonride 游戏串流](sources/projects/JustAnotherPU--moonride/apps/jap_moonride/store-source.json#L8)、[G’s Music 播放器](sources/projects/KhiSpec--idrive7-apps/apps/ng_spotify/store-source.json#L8)、[G’s TV 驻车播放器](sources/projects/KhiSpec--idrive7-apps/apps/ng_tv/store-source.json#L8)、[Penky G20 纸牌](sources/projects/solefir-org--penky_g20-mgu/apps/penky_g20/store-source.json#L8)、[驻车卡拉 OK](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_karaoke/store-source.json#L8)、[方块堆叠](sources/projects/mistergahan--mgu-backgammon/apps/dk_tetris/dk_tetris@0.1.1/rhmiData/variantGroups/Common/texts/zh_CN.json)、[M Arcade 驻车游戏](sources/projects/iAbadia--idrive-games/apps/iabadia_m_arcade/package-src/ui_draw.js)、[Park To Play 驻车控制台](sources/projects/cbcharlie--park-to-play/apps/parktoplay_console/src/screen.js)

[车机驻车视频（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_video/store-source.json#L8)、[OVER 9 反应测试](sources/projects/ytx9i--over9-sport/apps/over9_reaction/store-source.json#L8)、[车载相册](sources/projects/chyiz--idrive7-picture-frame/apps/picture_frame/locales/zh-CN.json)

**系统**

[车载热点](sources/projects/alexp50--bmw-apps/apps/hotspot_studio/store-source.json#L7)、[资源监视器](sources/projects/JustAnotherPU--mgu-apps/apps/jap_sysmon/store-source.json#L7)、[车机浏览器](sources/projects/pllanaio--mgu-browser/apps/mgu_browser/store-source.json#L7)、[车载网络](sources/projects/alexp50--bmw-apps/apps/vehicle_network/store-source.json#L7)、[Vizualyse Chromium](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_chromium/src/hmi-text.js)、[MGU 存储查看器](sources/projects/BMWEnthusiastUK--mgu-storage-monitor/apps/ab_storage/store-source.json#L8)、[车机文件浏览器](sources/projects/kokaonee--MGU-Apps/apps/file_explorer/store-source.json#L8)、[应用管理器](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_apps/store-source.json#L8)

[MGU 首页应用入口](sources/projects/dorindumitras--mgu-widget-app/apps/dorin_mguhome/store-source.json#L8)、[BMW AI 助手](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/mgu_chatgpt_bridge/store-source.json#L8)、[车机任务管理器](sources/projects/StepwiseCord804--Idrive_7_new_apps/apps/swc_tasks/store-source.json#L8)、[车机系统监测](sources/projects/angel-detailing--idrive7-ru/apps/sys_monitor/store-source.json#L8)、[G21 问候组件](sources/projects/thexozzz--idrive7-apps/apps/g21_hello/src/main.js)、[仪表显示测试](sources/projects/italomoraes--zelador-carro/apps/italo_telas_teste/package/rhmiData/variantGroups/Common/texts/zh_CN.json)、[Tailscale 配对二维码](sources/projects/marilykinson-glitch--mgu-tailscale-qr/apps/tailscale_qr/src/app.js)、[OVER 9 联系方式](sources/projects/ytx9i--over9-sport/apps/over9/store-source.json#L8)

[商店更新日志](sources/projects/alexp50--bmw-apps/revisions/9c407b6be77b/apps/alexp50_store_update_reader/store-source.json#L7)、[行车记录仪视频管理](sources/projects/chyiz--idrive7-dashcam-sender/apps/dashcam_sender/locales/zh-CN.json)、[LocalSend 文件传输](sources/projects/chyiz--mgu-localsend/apps/localsend/locales/zh-CN.json)

</details>

<details>
<summary><strong>上游自带简体中文</strong> · 换挡提示（Redline）、高德抬头显示增强、Cockpit+、RideBili 等</summary>

这些应用自带简体中文界面或语言包，部分需要在设置中切换语言。点击应用名可查看原项目的中文资源。

**驾驶**

[制动测试](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L5)、[加速计时](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L6)、[虚拟马力机](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L4)、[加速度仪](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L7)、[换挡提示](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L3)、[加减速计时](https://github.com/giuseppesalatino-boop/mgu-apps/blob/1099eb25939b9f995f408ce3e110c30df263cad7/true-time/app/locales/zh-CN.json)、[暖机助手](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L8)、[Dimon 制动测试](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L5)

[Dimon 车辆仪表](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L2)、[Dimon 加速计时](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L6)、[Dimon 虚拟马力机](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L4)、[Dimon 电驱数据](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L10)、[Dimon G 值仪表](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L7)、[Dimon 发动机设置](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L838)、[Dimon 换挡提示](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L3)、[Dimon 暖机助手](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L8)

[Perea 乙醇燃料数据](https://github.com/alexpereap/pereaperformance-idrive7-apps/blob/d78239a80e047dbdf02331c13efeae89b9d4b2f9/kit/runtime/locales/zh-CN.json#L119)、[Woody 行程记录](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L411)、[Woody 起步计时](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_launch/zh-CN.json)、[Woody 暖机 HUD](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_warmhud/zh-CN.json)、[车机电驱数据（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_electric/zh-CN.json)、[xDrive 四驱数据](https://github.com/giuseppesalatino-boop/mgu-apps/blob/540a150fc0a9eb401e8c545ee6c18e931dd61033/xdrive-live-data/app/locales/zh-CN.json)

**诊断**

[行车监测](https://github.com/arefahmad/idrive7-apps/blob/54cbce13692710f2cb5a6bd38457acf43ec08171/kit/runtime/locales/zh-CN.json#L757)、[增压仪表](https://github.com/giuseppesalatino-boop/mgu-apps/blob/540a150fc0a9eb401e8c545ee6c18e931dd61033/ecu-live-data/app/locales/zh-CN.json)、[车辆仪表](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L2)、[DPF 仪表](https://github.com/giuseppesalatino-boop/mgu-apps/blob/540a150fc0a9eb401e8c545ee6c18e931dd61033/dpf-monitoring/app/locales/zh-CN.json)、[故障码](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L9)、[eDrive 仪表](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L10)、[发动机配置](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L839)、[实时数据](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L1280)

[保养信息](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L11)、[ZF 8HP 变速箱](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L840)、[Dimon 故障码扫描](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L9)、[Dimon 实时数据](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L765)、[Dimon 保养信息](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L11)、[Dimon ZF 8HP 数据](https://github.com/DimonPrograms/dimonprograms-apps/blob/5031c0287c4e90e7c8bdff076b594bbfd3897dee/kit/runtime/locales/zh-CN.json#L839)、[颗粒捕集器监测](https://github.com/sas46/idrive7_dpf_app/blob/749631300837d24e3f25012652dd233f17e6eba8/translations/languages/CN.json)、[Woody 只读诊断](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_diag/zh-CN.json)

[车机数据记录（简中）](https://github.com/Paget96/Paget96-Garage/blob/04c993f7d3fdfee0e2962ebe6d6fc95542b2151d/kit/runtime/locales/apps/p96_datalog/zh-CN.json)、[车机健康面板（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_health/zh-CN.json)

**座舱**

[氛围灯设置](https://github.com/cauliflowermossgrape/idrive7-apps/blob/1afb5499bccd968316d2d3dd4ce611c4bb9fe83b/kit/runtime/locales/zh-CN.json#L1654)、[Cluster+ 仪表与抬头显示](https://github.com/chyiz/idrive7-cluster-plus/blob/d2a700aae3b8bf53efccd1226e72e15563c6177e/apps/cluster_metrics/locales/zh-CN.json)、[idv7lol 仪表](https://github.com/ALMSTRA/idv7lol/blob/1479c8feadf72d731c6b34781174ef741a1628a4/kit/runtime/locales/zh-CN.json#L1619)、[Shadow 仪表](https://github.com/leochao1212/eva-hud/blob/e276bdfa72b61c9aa05f4a482c0627c26840ede4/kit/runtime/locales/zh-CN.json#L1239)、[Woody 氛围灯](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_ambient/zh-CN.json)、[Woody 行车录像](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L366)、[Woody 智能家居](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L642)、[Woody 抬头显示](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_hud/zh-CN.json)

[车机抬头显示（简中）](https://github.com/Paget96/Paget96-Garage/blob/04c993f7d3fdfee0e2962ebe6d6fc95542b2151d/kit/runtime/locales/apps/p96_hud/zh-CN.json)、[车机灯光面板（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_lights/zh-CN.json)、[车机待机面板（简中）](https://github.com/Paget96/Paget96-Garage/blob/a44da7e55c53f94507679e6f7edabcb776209d34/kit/runtime/locales/apps/p96_standby/zh-CN.json)

**出行**

[养护记录](https://github.com/arefahmad/idrive7-apps/blob/54cbce13692710f2cb5a6bd38457acf43ec08171/kit/runtime/locales/zh-CN.json#L756)、[预计到达时间](https://github.com/arefahmad/idrive7-apps/blob/51fc48560f77fe0e51e3030c3ab1a5c69cd0ed4e/kit/runtime/locales/zh-CN.json#L867)、[加油记录](https://github.com/dzooky/bmrmodz/blob/02081e0039c389e9cbaaee531c73e0bb3702f823/apps/spritmonitor/additional-locales.js#L6)、[Cockpit+ 驾驶舱增强](https://github.com/Hyperionism/idrive7-cockpit-plus/blob/8459ae5f1b70a024cd96aac607f3f5432899b3e4/vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/locales/zh-CN.json#L3)、[地图仪表盘显示](https://github.com/robertnisipeanu/idrive-apps/blob/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/apps/robertn_waze_cluster/locales/zh-CN.json)、[BMW HUD 路线提示](https://github.com/bigfu-99/bmw-hud-nav/blob/e4eb1d2c5ff5b577db54862b6438ed7f4d614d31/src/hud_nav_app.js#L480)、[HiCar 车机互联](https://github.com/1031527554/id7HC/blob/3e1e43eab45cfa49bf9bf872a3ab4e8c1f7287a1/apps/hicar7_app/src/strings.zh.json)、[地区测速提示](https://github.com/istt1899/bmw-kaluga-cameras/blob/c3ce3e72c1b45c26f6af19fdc703f94631996d7b/apps/marku_kaluga_cameras/locales/zh-CN.json)

[Cockpit+ 全屏驾驶舱（hiawind 版）](https://github.com/hiawind/idrive7-cockpit-plus/blob/0d8d55b0a1a41bad7e12f825c2920089291d1568/vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/locales/zh-CN.json#L3)、[高德抬头显示增强](https://github.com/HXYerror/bmw-amap-hud/blob/8df504f2fd54da0d226929eac375745c3ee92aa9/store-packages/xu_amap_hud/src/xu_amap_hud.js#L1418)

**娱乐**

[车载歌词](https://github.com/arefahmad/idrive7-apps/blob/51fc48560f77fe0e51e3030c3ab1a5c69cd0ed4e/kit/runtime/locales/zh-CN.json#L758)、[Freedoom](https://github.com/cauliflowermossgrape/idrive7-apps/blob/d7f8b928ddc421ab8d940d7e03277fcf6dfe54e0/kit/runtime/locales/zh-CN.json#L12)、[RideTube](https://github.com/JustAnotherPU/ridetube/blob/f84f2f4ddfc35680cebf9b2ad86dba14eb54b3e6/kit/runtime/locales/zh-CN.json#L3)、[Jellyfin 媒体客户端](https://github.com/leschi/mgu-media-client/blob/1bb0b898137baeff6ddde3280ce3a27295879bf1/kit/runtime/locales/zh-CN.json#L819)、[RideBili](https://github.com/SleepyK911/RideBili/blob/d6e849b1efa702b9f13380511bee271030efb129/apps/ride_bili/main.js#L294)、[IPTV 播放列表](https://github.com/giuseppesalatino-boop/mgu-apps/blob/6c764d97d6c5613ab0c06f55791bbabe98685f8e/iptv-m3u/apps/iptv_m3u/locales/zh-CN.json)

**系统**

[MGU Store](https://github.com/robertnisipeanu/mgu-store/blob/5b367ff8b33caca82a00715eb9af537aa19e228d/apps/robertn_store/locales/zh-CN.json)、[系统监视器](https://github.com/hexlay/idrive7-system-monitor/blob/145ca1f72b1e3e13ea9b2fb33ab3300700378077/kit/runtime/locales/zh-CN.json#L1210)、[驾驶员配置管理](https://github.com/glnulled/bmw-apps/blob/5c528968bb133d6b6f3e228f3c198cd9684ecb8c/kit/runtime/locales/apps/glnulled_driver_profiles/zh-CN.json)、[Woody 开发 HUD](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_devhud/zh-CN.json)、[输入事件查看器](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_inputlab/zh-CN.json)、[Woody Link](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/apps/woodr_link/zh-CN.json)、[屏幕校准工具](https://github.com/WoodyCode23/woody-apps/blob/fa4674a184c9a41b6acafb89aaf269bf336a6343/kit/runtime/locales/zh-CN.json#L1181)、[BCS Asia 商店](https://github.com/bcs-asia/app-store/blob/e12b47367e77f5c975b3bdbe8aee6637aa18a3d1/apps/bcs_store/locales/zh-CN.json)

</details>

<details>
<summary><strong>补充翻译</strong> · 动力仪表、M-Copilot、同步歌词（Testi）等</summary>

原项目已有部分中文提示，本仓库补译了菜单和状态信息。点击应用名可查看上游已有的译文。

**驾驶**

[M-Copilot](https://github.com/hexlay/idrive7-custom-apps/blob/190168b5c6b6d1ef4c8ed7d566c3fda9abc0fe01/kit/runtime/locales/zh-CN.json#L664)、[行程电脑](https://github.com/alexp50/bmw-apps/blob/4fb5a5dba1ec7c6a57545ae935a14cb91a194d19/kit/runtime/locales/zh-CN.json#L503)、[ACR 性能面板](https://github.com/acrgroupja/Idrive7-rel/blob/7385622993fb2183e51a3beea682c10b8794eee9/kit/runtime/locales/zh-CN.json#L1724)、[Advokat 发动机设置](https://github.com/mlurker/bmw-idrive7-advokat/blob/a59dca42cddbba1f898195d904240f337264eed0/kit/runtime/locales/zh-CN.json#L988)、[M Drive 驾驶面板](https://github.com/ENJATZ/idrive7-apps/blob/aebd7039052945459aeb3da23e9544622d78475b/kit/runtime/locales/zh-CN.json#L989)、[NRP 发动机数据](https://github.com/Yaz210g/nrp-idrive-apps/blob/6f9dc9960a3f10a71936fba083abbafe554bfb31/kit/runtime/locales/zh-CN.json#L989)、[Proven 实时仪表](https://github.com/Provenperformancesolutions/proven-apps/blob/0241dca0f8c1d7dd7f38fb97a04c1b924ae1fa12/kit/runtime/locales/zh-CN.json#L81)、[QM Motorsport 赛道仪表](https://github.com/schnimo/qm-apps/blob/744941f926235fcbfe47e16be1e668b95e77bd47/kit/runtime/locales/zh-CN.json#L268)

[Smiley 性能仪表](https://github.com/dmyat/smiley/blob/00fe6037aab098ac0b8accbe795da099f2391516/kit/runtime/locales/zh-CN.json#L665)

**诊断**

[动力仪表](https://github.com/pinguinooo/idrive7-apps/blob/660d132592dd32afcca9ee9325d7e481bfd39f06/kit/runtime/locales/zh-CN.json#L268)、[Mon Vitals](https://github.com/benspa900/mon-vitals-idrive7/blob/c4866d566e73f8a9778dcbb2c04467bbb0da7ac0/kit/runtime/locales/zh-CN.json#L269)、[elDrive 充电仪表](https://github.com/beele/eldrive/blob/64d66ce6e0c89567b443c8715bab3675a0286a65/kit/runtime/locales/zh-CN.json#L808)、[车辆遥测](https://github.com/alexp50/bmw-apps/blob/4fb5a5dba1ec7c6a57545ae935a14cb91a194d19/kit/runtime/locales/zh-CN.json#L267)

**座舱**

[Cockpit 综合面板](https://github.com/snorkmitzumi/idrive-apps/blob/37f6dc4a82a42117ef9d9a693b196c21b5b96586/kit/runtime/locales/zh-CN.json#L81)

**娱乐**

[同步歌词（Testi）](https://github.com/massilucio97-eng/idrive7-apps/blob/d7f72eea57bc730275db7f4ff2e4a17aebb5ee67/lyrics/kit/runtime/locales/zh-CN.json#L838)

</details>

<details>
<summary><strong>功能扩展与适配</strong> · 地图仪表盘显示、MGU Store、TJM 仪表等</summary>

[地图仪表盘显示](https://github.com/robertnisipeanu/idrive-apps)和 [MGU Store](https://github.com/robertnisipeanu/mgu-store) 由 [robertnisipeanu](https://github.com/robertnisipeanu) 开发，均自带简体中文。本仓库扩展了以下功能。

- [地图仪表盘显示](sources/projects/robertnisipeanu--idrive-apps/apps/robertn_waze_cluster/)可在「常规」中开启「导航时显示 ///M3」。使用 CarPlay 导航时，仪表顶部显示 [///M3 徽标](sources/projects/robertnisipeanu--idrive-apps/native/cluster-guide-m3/)，保留原厂媒体卡片和 Redline 的 HUD 转向提示。
- 当百度地图在巡航时看不到车辆位置，可在「地图仪表盘显示」的 CarPlay 设置中试用[单布局兼容模式](sources/projects/robertnisipeanu--idrive-apps/native/waze-on-cluster/)。默认关闭，开启后所有 CarPlay 地图使用同一画幅。
- [MGU Store](sources/projects/robertnisipeanu--mgu-store/apps/robertn_store/)可在「来源」页恢复已移除的 GitHub 应用源，也支持直接输入以 `/releases` 结尾的地址。

以下应用除了汉化，还调整了默认设置或修复了兼容性问题。

| 应用 | 本仓库的调整 |
| --- | --- |
| [附近见闻](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_nearby/) | 使用中文百科和中文朗读。联网搜索和在线朗读默认关闭。 |
| [意大利加油站](sources/projects/massilucio97-eng--idrive7-apps/apps/mas_carburante/) | 默认关闭手机定位、手机通知、氛围灯闪烁提醒和月报。 |
| [仪表挡位叠加](sources/projects/openringlabs--m-apps/apps/gear_overlay/) | 移除随主机自动启动的设置。 |
| [TJM F30 仪表](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/f30_cluster/)、[TJM 仪表主题](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/zekai_cluster_themes/) | 缺少语言、驾驶员配置或联网封面模块时，仍能使用基础仪表。 |
| [Chepa 赛道仪表](sources/projects/bord-web--chepa-racing/apps/chepa_racing/) | 兼容旧版运行库的「全部停止」操作。 |
| [电动车充电曲线](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_charge/)、[电动车能效助手](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_coach/)、[电池预调节状态](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_precond/)、[能量回收数据](sources/projects/Freeway6--BMWeDriveApps/apps/i4ev_regen/) | 打包时补齐启动所需的上游公共模块。 |

[DPF 仪表](sources/projects/giuseppesalatino-boop--mgu-apps/dpf-monitoring/app/)和[车机数据记录（简中）](sources/projects/Paget96--Paget96-Garage/apps/p96_datalog/)自带简体中文，本仓库取消了这两款应用的自动启动。

[Retro 复古仪表](sources/projects/m1abramyan--m1cluster/apps/manuk_retro_cluster/store-source.json#L8) 和 [CockpitTube](sources/projects/onurciner--bmw-id-cockpit-tube/apps/onur_bmw_id_cockpit_tube/store-source.json#L8) 的链接指向本仓库的译文。暂时无法访问对应的上游提交，尚未确认原版是否自带简体中文。

</details>

## 兼容性说明

先核对应用声明的车机系统，再确认所需仪表、HUD 和其他硬件。如果商店提示「不适用于此主机」，请停止安装。发布清单中的系统标注无法覆盖所有车型和固件差异。

- **音乐封面背景与导航徽标**需要标准版 ID7 仪表盘渲染器 `cluster-render` 0.11.0。首次安装配套组件后，请停车重启主机。详见[封面背景设置](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/README.md)和[导航徽标设置](sources/projects/robertnisipeanu--idrive-apps/native/cluster-guide-m3/)。
- **Cockpit+** 使用专用渲染器。请在 [Hyperionism 版](sources/projects/Hyperionism--idrive7-cockpit-plus/)和 [hiawind 版](sources/projects/hiawind--idrive7-cockpit-plus/)中选一个，并添加 [Cockpit+ 专用运行组件源](https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/cockpit-plus/catalog.json)。
- **F40 仪表**请按变速箱选择[手动挡](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets/)或[自动挡](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets_auto/)版本，停车后再切换仪表样式。
- **[M Power 动力仪表](https://github.com/KKJatt/M-Power)** 适用于 ID7 和 ID8。应用在车机本地读取 VIN 识别车型，也可手动选择。演示模式显示模拟数据，关闭后才显示实车读数。
- **[ARCANA 仪表配色](sources/projects/alexbxl666--arcana/apps/arcana/README.md)** 适用于 ID7 全液晶仪表。首次使用请停车后按仪表刻度选择布局。F40 的 260/7 布局仍在试验中。
- **高德抬头显示增强**需要原厂 HUD。[上游已标记 0.8.3](https://github.com/HXYerror/bmw-amap-hud/releases/tag/v0.8.3) 和 [0.8.4](https://github.com/HXYerror/bmw-amap-hud/releases/tag/v0.8.4) 存在已知问题，建议暂缓安装。部分车型退出倒挡后可能停止识别高德地图，使用上游 U 盘离线包再次升级也可能失败。本源保留 0.8.3，不自动降级。引擎随车机启动，默认开启超速氛围灯提醒。截图和诊断日志默认关闭，开启任一项都可能将行车数据写入 U 盘。旧版 0.8.0 即使关闭诊断日志也可能记录行车数据。

## 常见问题

<details>
<summary>车机连接手机热点后显示 0 个组件、下载很慢，或每个应用都显示 64 MB</summary>

<a name="手机热点代理"></a>

手机开启代理或 VPN 后，车机通过热点上网时不一定会使用手机上的代理。如果 MGU Store 需要通过代理访问 GitHub，请停车后按以下步骤设置。

1. **连接热点。** 打开手机个人热点，让车机通过 Wi-Fi 连接。在手机上启动代理或 VPN。
2. **开启共享。** 按所用软件开启 HTTP 代理共享。若有「允许局域网访问」开关，请一并打开。记下手机当前显示的热点 IP 和 HTTP 端口。
   - **Quantumult X** 在设置的 VPN 区域打开「HTTP 代理服务器」，查看弹窗中的 `IP:端口`。
   - **Shadowrocket** 打开「设置 → 代理共享 → 启用共享」，查看「IP」和「端口」。无需开启 HTTPS 解密。
3. **设置车机代理。** 在 MGU Store 中打开「设置 → 网络选项 → 代理」，在「地址」中输入 `http://手机IP:端口`，确认「代理」已开启。例如手机显示 `172.20.10.1:8899`，车机就填 `http://172.20.10.1:8899`。请使用手机上实际显示的值。
4. **验证下载。** 选择「设置 → 立即检查」，确认来源能刷新，再试下载一个应用。重连热点后重新核对 IP 和端口。换回直连网络时，关闭商店代理和手机上的代理共享。

如果仍然失败，请关闭商店代理，换一个能直连 GitHub 的 Wi-Fi 重试，记录「来源」中检查失败的来源名称和完整报错。

</details>

<details>
<summary>提示缺少组件，或已装版本低于要求</summary>

记下组件 ID 和最低版本，在「已安装」中查看实际版本，再按来源核对「主机工具」。如果应用和配套工具对同一组件的版本要求不同，请按较高的要求检查。

| 商店提示的组件 ID | 来源 |
| --- | --- |
| `mgu-python`、`mgu-deploy`、`mgu-updater`、`mgu-render` | [标准运行组件源](https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/catalog.json) |
| `idrive7-renderd`、`mgu-inputgate`、`cluster-comfort-art` | [中文应用源](#在车机中添加来源) |
| 普通应用的 `cluster-render`、`waze-on-cluster` | 前者来自标准运行组件源，后者来自中文应用源 |
| Cockpit+ 的 `cluster-render`、`waze-on-cluster` | [Cockpit+ 专用源](https://raw.githubusercontent.com/zhanyce/mgu-apps-zh/main/runtime/cockpit-plus/catalog.json) |

同名组件请按应用选择来源。如果提示缺少 `renderer` 能力，请检查 `mgu-render` 或 `idrive7-renderd`。仪表盘渲染器 `cluster-render` 用于仪表显示。

</details>

<details>
<summary>仓库发布了新版本，商店却没有更新提示</summary>

先在[最近更新](https://github.com/zhanyce/mgu-apps-zh/releases/latest)中确认目标应用的版本。每个发布批次只包含发生变化的应用或组件。在「已安装」中检查应用的原来源和版本，刷新来源后再打开该应用。切换来源不会自动降级。

</details>

<details>
<summary>安装失败、提示等待重启，或找不到应用图标</summary>

主机工具通常没有独立应用入口。请在「已安装」中核对应用和组件版本。商店提示重启时，停车后按提示重启主机。若显示安装失败，请记录失败步骤和完整报错，先保留现有数据和基础组件。

向 [Issues](https://github.com/zhanyce/mgu-apps-zh/issues) 反馈时，附上车型、系统和固件、商店版本、应用名、版本、来源及报错中的组件 ID。分享截图和日志前，请遮住 VIN、车牌、账户及令牌。

</details>

<a name="上游仓库与收录应用"></a>

## 社区与贡献

欢迎通过 [Issues](https://github.com/zhanyce/mgu-apps-zh/issues) 推荐开源应用、纠正翻译或反馈兼容性问题。推荐应用请附原项目链接。反馈问题时，请注明车机型号、应用名称和版本，翻译问题可直接附菜单截图。

<details>
<summary>按原项目查找应用源码</summary>

[应用清单](data/apps.json)中的 `project` 指向原仓库，`source` 指向收录的具体版本。

<!-- upstream-table:start -->

下表列出 132 个上游仓库及本合集收录的 267 款应用。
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
| [alexbxl666/arcana](https://github.com/alexbxl666/arcana) | 1 | [ARCANA 仪表配色](sources/projects/alexbxl666--arcana/apps/arcana/) |
| [alexbxl666/f40-cluster-widgets](https://github.com/alexbxl666/f40-cluster-widgets) | 2 | [F40 仪表（手动挡）（F40 Widgets）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets/)、[F40 仪表（自动挡）（F40 Widgets Auto）](sources/projects/alexbxl666--f40-cluster-widgets/apps/f40_widgets_auto/) |
| [alexp50/bmw-apps](https://github.com/alexp50/bmw-apps) | 18 | [HUD 显示设置（Drive HUD）](sources/projects/alexp50--bmw-apps/apps/drive_hud_full/)、[xDrive 仪表（xDrive Studio）](sources/projects/alexp50--bmw-apps/apps/xdrive_studio/)、[仪表摄像头（Night Vision Cluster）](sources/projects/alexp50--bmw-apps/apps/front_camera_cluster/)、[后排舒适控制（Rear Comfort）](sources/projects/alexp50--bmw-apps/apps/rear_comfort/)、[商店更新日志（Store Update Reader）](sources/projects/alexp50--bmw-apps/revisions/9c407b6be77b/apps/alexp50_store_update_reader/)、[座舱工具（Cockpit Tools）](sources/projects/alexp50--bmw-apps/revisions/30c9cdecf5e9/apps/cluster_light_keeper/)、[柴油颗粒捕集器（DPF Monitor）](sources/projects/alexp50--bmw-apps/apps/dpf_monitor/)、[氛围灯工作室（Ambient Studio）](sources/projects/alexp50--bmw-apps/apps/ambient_studio_full/)、[泊车距离（Parking & Clearance）](sources/projects/alexp50--bmw-apps/apps/parking_clearance/)、[空气悬架（Ride Height Studio）](sources/projects/alexp50--bmw-apps/apps/ride_height/)、[绿灯提醒（Green Light Alert）](sources/projects/alexp50--bmw-apps/apps/green_light_alert/)、[自动启停记录（Start/Stop Insight）](sources/projects/alexp50--bmw-apps/apps/start_stop_insight/)、[行程电脑（Road Trip Computer）](sources/projects/alexp50--bmw-apps/apps/road_trip_computer/)、[车载热点（Hotspot Studio）](sources/projects/alexp50--bmw-apps/apps/hotspot_studio/)、[车载网络（Vehicle Network）](sources/projects/alexp50--bmw-apps/apps/vehicle_network/)、[车辆健康（Vehicle Health Center）](sources/projects/alexp50--bmw-apps/apps/vehicle_health/)、[车辆遥测（Telemetry Studio）](sources/projects/alexp50--bmw-apps/apps/telemetry_studio/)、[驾驶辅助状态（ADAS Feature Probe）](sources/projects/alexp50--bmw-apps/apps/adas_feature_probe/) |
| [alexpereap/pereaperformance-idrive7-apps](https://github.com/alexpereap/pereaperformance-idrive7-apps) | 2 | [Perea 乙醇燃料数据（Flex Fuel）](sources/projects/alexpereap--pereaperformance-idrive7-apps/apps/perea_mhd_flex/)、[Perea 仪表主题（Cluster Themes）](sources/projects/alexpereap--pereaperformance-idrive7-apps/apps/perea_cluster_themes/) |
| [ALMSTRA/idv7lol](https://github.com/ALMSTRA/idv7lol) | 1 | [idv7lol 仪表](sources/projects/ALMSTRA--idv7lol/apps/idv7lol/) |
| [Alvis1337/mgu-ethanol](https://github.com/Alvis1337/mgu-ethanol) | 1 | [乙醇含量监测（Ethanol）](sources/projects/Alvis1337--mgu-ethanol/apps/alvis_ethanol/) |
| [AnamRaz/bmwApps](https://github.com/AnamRaz/bmwApps) | 1 | [BMW 组合仪表（BMW Cluster）](sources/projects/AnamRaz--bmwApps/apps/bmw_cluster/) |
| [angel-detailing/idrive7-ru](https://github.com/angel-detailing/idrive7-ru) | 1 | [车机系统监测（Системный монитор）](sources/projects/angel-detailing--idrive7-ru/apps/sys_monitor/) |
| [arefahmad/idrive7-apps](https://github.com/arefahmad/idrive7-apps) | 11 | [Aref 座舱氛围灯（Cabin Light）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_ambient/)、[Aref 抬头显示（HUD）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hud/)、[Aref 行车总览（Car Hub）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_hub/)、[养护记录（Car Care）](sources/projects/arefahmad--idrive7-apps/apps/aref_carcare/)、[应用管理器（App Manager）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_apps/)、[行车监测（Car Watch）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_carwatch/)、[车机接口目录（Car Explorer）](sources/projects/arefahmad--idrive7-apps/apps/aref_explorer/)、[车载歌词（Car Lyrics）](sources/projects/arefahmad--idrive7-apps/apps/aref_carlyrics/)、[轮胎设置（Tire Setup）](sources/projects/arefahmad--idrive7-apps/apps/aref_tires/)、[远程启动空调设置（Start Climate）](sources/projects/arefahmad--idrive7-apps/revisions/829827bcf4a6/apps/aref_startclimate/)、[预计到达时间（ETA Bar）](sources/projects/arefahmad--idrive7-apps/apps/aref_eta/) |
| [arwin-cc/mgu-apps](https://github.com/arwin-cc/mgu-apps) | 1 | [OBD 诊断桥接（OBD Bridge）](sources/projects/arwin-cc--mgu-apps/apps/noahg_obdbridge/) |
| [bcs-asia/app-store](https://github.com/bcs-asia/app-store) | 1 | [BCS Asia 商店（BCS STORE）](sources/projects/bcs-asia--app-store/apps/bcs_store/) |
| [beele/eldrive](https://github.com/beele/eldrive) | 1 | [elDrive 充电仪表](sources/projects/beele--eldrive/apps/eldrive/) |
| [benspa900/mon-vitals-idrive7](https://github.com/benspa900/mon-vitals-idrive7) | 2 | [F44 交通标志诊断（Diagnostic panneaux F44）](sources/projects/benspa900--mon-vitals-idrive7/apps/f44_traffic_diag/)、[Mon Vitals](sources/projects/benspa900--mon-vitals-idrive7/apps/benspa_vitals/) |
| [bigfu-99/bmw-hud-nav](https://github.com/bigfu-99/bmw-hud-nav) | 1 | [BMW HUD 路线提示（HUD 导航）](sources/projects/bigfu-99--bmw-hud-nav/apps/bmw_hud_nav/) |
| [bimmer-lab/apps](https://github.com/bimmer-lab/apps) | 2 | [HUD 小组件（HUD Widgets）](sources/projects/bimmer-lab--apps/apps/idrive_hud_widgets/)、[仪表主题（Cluster Themes）](sources/projects/bimmer-lab--apps/apps/cluster_themes/) |
| [BMWEnthusiastUK/mgu-storage-monitor](https://github.com/BMWEnthusiastUK/mgu-storage-monitor) | 1 | [MGU 存储查看器（MGU Storage Monitor）](sources/projects/BMWEnthusiastUK--mgu-storage-monitor/apps/ab_storage/) |
| [bord-web/chepa-racing](https://github.com/bord-web/chepa-racing) | 1 | [Chepa 赛道仪表（Chepa Racing）](sources/projects/bord-web--chepa-racing/apps/chepa_racing/) |
| [Brusk-eng/carplay-map-cluster](https://github.com/Brusk-eng/carplay-map-cluster) | 1 | [CarPlay 仪表地图开关（Map on cluster）](sources/projects/Brusk-eng--carplay-map-cluster/apps/carplay_map_toggle/) |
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
| [istt1899/bmw-kaluga-cameras](https://github.com/istt1899/bmw-kaluga-cameras) | 1 | [地区测速提示（Waze Стрелка）](sources/projects/istt1899--bmw-kaluga-cameras/apps/marku_kaluga_cameras/) |
| [italomoraes/zelador-carro](https://github.com/italomoraes/zelador-carro) | 1 | [仪表显示测试（Teste de telas (Mapas no painel)）](sources/projects/italomoraes--zelador-carro/apps/italo_telas_teste/) |
| [ivanivanov23022005-pixel/mgu-drive](https://github.com/ivanivanov23022005-pixel/mgu-drive) | 1 | [C365 驾驶仪表（Drive）](sources/projects/ivanivanov23022005-pixel--mgu-drive/apps/c365_drive/) |
| [james10424/idrive7-custom](https://github.com/james10424/idrive7-custom) | 1 | [自定义 HUD（Custom HUD）](sources/projects/james10424--idrive7-custom/apps/custom_hud/) |
| [jmwhelan/Fitviewer](https://github.com/jmwhelan/Fitviewer) | 1 | [Fit Viewer 行车录像](sources/projects/jmwhelan--Fitviewer/apps/fitviewer_dashcam/) |
| [juaneteavilan-spec/track-day-mode](https://github.com/juaneteavilan-spec/track-day-mode) | 1 | [M240i 赛道模式（Track Day Mode）](sources/projects/juaneteavilan-spec--track-day-mode/apps/m240_track_day/) |
| [JustAnotherPU/mgu-apps](https://github.com/JustAnotherPU/mgu-apps) | 1 | [资源监视器（iDrive Monitor）](sources/projects/JustAnotherPU--mgu-apps/apps/jap_sysmon/) |
| [JustAnotherPU/moonride](https://github.com/JustAnotherPU/moonride) | 1 | [Moonride 游戏串流](sources/projects/JustAnotherPU--moonride/apps/jap_moonride/) |
| [JustAnotherPU/ridetube](https://github.com/JustAnotherPU/ridetube) | 1 | [RideTube](sources/projects/JustAnotherPU--ridetube/apps/jap_ridetube/) |
| [JustAnotherPU/ridewatch](https://github.com/JustAnotherPU/ridewatch) | 1 | [RideWatch 摄像头](sources/projects/JustAnotherPU--ridewatch/apps/jap_ridewatch/) |
| [JustAnotherPU/waze-hud](https://github.com/JustAnotherPU/waze-hud) | 1 | [JAP Waze 仪表版（Waze HUD）](sources/projects/JustAnotherPU--waze-hud/apps/jap_waze_cluster/) |
| [JustG20/g20-sport-plus-cluster](https://github.com/JustG20/g20-sport-plus-cluster) | 1 | [M340i 赛道仪表（M340i Track）](sources/projects/JustG20--g20-sport-plus-cluster/apps/justg20_m340i_track/) |
| [KalinYorgov/idrive7_opf_app](https://github.com/KalinYorgov/idrive7_opf_app) | 1 | [汽油颗粒捕集器监测（OPF Monitor）](sources/projects/KalinYorgov--idrive7_opf_app/apps/idrive7_opf_app/) |
| [kazdenleo/mgu-car-expenses](https://github.com/kazdenleo/mgu-car-expenses) | 3 | [座舱氛围灯（Подсветка）](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_lights/)、[用车记账（Расходы）](sources/projects/kazdenleo--mgu-car-expenses/apps/car_expenses/)、[附近见闻（Рядом）](sources/projects/kazdenleo--mgu-car-expenses/apps/cabin_nearby/) |
| [KhiSpec/idrive7-apps](https://github.com/KhiSpec/idrive7-apps) | 3 | [G’s Dash 多主题仪表（G's Dash）](sources/projects/KhiSpec--idrive7-apps/apps/ng_gsdash/)、[G’s Music 播放器（G's Music）](sources/projects/KhiSpec--idrive7-apps/apps/ng_spotify/)、[G’s TV 驻车播放器（G's TV）](sources/projects/KhiSpec--idrive7-apps/apps/ng_tv/) |
| [kittu5523/id7-cluster](https://github.com/kittu5523/id7-cluster) | 1 | [Kluster 飞行仪表主题](sources/projects/kittu5523--id7-cluster/apps/kluster/) |
| [KKJatt/M-Power](https://github.com/KKJatt/M-Power) | 1 | [M Power 动力仪表](sources/projects/KKJatt--M-Power/apps/m_power/) |
| [kokaonee/MGU-Apps](https://github.com/kokaonee/MGU-Apps) | 2 | [主动格栅控制（AGS Control）](sources/projects/kokaonee--MGU-Apps/apps/ags_control/)、[车机文件浏览器（File Explorer）](sources/projects/kokaonee--MGU-Apps/apps/file_explorer/) |
| [leochao1212/eva-hud](https://github.com/leochao1212/eva-hud) | 1 | [Shadow 仪表](sources/projects/leochao1212--eva-hud/apps/shadow_dash/) |
| [leschi/mgu-media-client](https://github.com/leschi/mgu-media-client) | 1 | [Jellyfin 媒体客户端（Media Client）](sources/projects/leschi--mgu-media-client/apps/media/) |
| [m1abramyan/m1cluster](https://github.com/m1abramyan/m1cluster) | 1 | [Retro 复古仪表（Retro Cluster）](sources/projects/m1abramyan--m1cluster/apps/manuk_retro_cluster/) |
| [M850i-amn/idrive7-apps](https://github.com/M850i-amn/idrive7-apps) | 2 | [CarPlay HUD 歌词](sources/projects/M850i-amn--idrive7-apps/apps/amn_hudlyrics/)、[转向侧向视图（Side View）](sources/projects/M850i-amn--idrive7-apps/apps/amn_sideview/) |
| [marilykinson-glitch/mgu-tailscale-qr](https://github.com/marilykinson-glitch/mgu-tailscale-qr) | 1 | [Tailscale 配对二维码（Tailscale QR）](sources/projects/marilykinson-glitch--mgu-tailscale-qr/apps/tailscale_qr/) |
| [markoni1408/mgu-homeassistant](https://github.com/markoni1408/mgu-homeassistant) | 1 | [Home Assistant 车机面板](sources/projects/markoni1408--mgu-homeassistant/apps/mdev_homeassistant/) |
| [massilucio97-eng/idrive7-apps](https://github.com/massilucio97-eng/idrive7-apps) | 2 | [同步歌词（Testi）](sources/projects/massilucio97-eng--idrive7-apps/lyrics/apps/mas_testi/)、[意大利加油站（Carburante）](sources/projects/massilucio97-eng--idrive7-apps/apps/mas_carburante/) |
| [mazzahaker/idrive8-features](https://github.com/mazzahaker/idrive8-features) | 1 | [xDrive 模式管理（xDriveRemover）](sources/projects/mazzahaker--idrive8-features/apps/mazzahaker_xdrive_remover/) |
| [metil31/idrive-apps](https://github.com/metil31/idrive-apps) | 1 | [行车温度叠加（Drive Temps）](sources/projects/metil31--idrive-apps/apps/drive_temps/) |
| [mistergahan/mgu-backgammon](https://github.com/mistergahan/mgu-backgammon) | 2 | [方块堆叠（Тетрис）](sources/projects/mistergahan--mgu-backgammon/apps/dk_tetris/)、[西洋双陆棋（Нарды）](sources/projects/mistergahan--mgu-backgammon/apps/dk_backgammon/) |
| [mlurker/bmw-idrive7-advokat](https://github.com/mlurker/bmw-idrive7-advokat) | 1 | [Advokat 发动机设置（Advokat Engine Config）](sources/projects/mlurker--bmw-idrive7-advokat/apps/advokat_live_adjustments/) |
| [NamelsMissing/mgu-apps](https://github.com/NamelsMissing/mgu-apps) | 12 | [G21 加热控制（Heating Comfort）](sources/projects/NamelsMissing--mgu-apps/apps/g21_wheelheat/)、[G21 氛围灯（Ambient Lighting）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/g21_ambient/)、[GIF 首页组件（GIF Home）](sources/projects/NamelsMissing--mgu-apps/apps/gif_home/)、[MGU 视频中心（MGU Video Hub）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_video_hub/)、[MGU 音频诊断（MGU Audio Diagnostics）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_audio_diagnostics/)、[MGU 驻车游戏机（Game Station）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/mgu_gamestation/)、[主动声浪（Active Sound）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/active_sound/)、[仪表歌词（Cluster Lyrics）](sources/projects/NamelsMissing--mgu-apps/apps/cluster_lyrics/)、[外部灯光展示（Light Show）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/light_show/)、[自定义仪表（Custom Cluster）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/custom_cluster/)、[节能驾驶教练（Eco Coach）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/eco_coach/)、[音频均衡器（Equalizer）](sources/projects/NamelsMissing--mgu-apps/revisions/4f42fe4a1358/apps/equalizer/) |
| [NamelsMissing/mgu-apps-beta](https://github.com/NamelsMissing/mgu-apps-beta) | 3 | [Blitzer 状态（Blitzer Status）](sources/projects/NamelsMissing--mgu-apps-beta/apps/blitzer_status/)、[远程启动诊断（Remote Start Diagnostics）](sources/projects/NamelsMissing--mgu-apps-beta/apps/remote_start_diagnostics/)、[驻车小游戏（MGU GameSnacks）](sources/projects/NamelsMissing--mgu-apps-beta/apps/mgu_gamesnacks/) |
| [NamelsMissing/mgu-chatgpt-bridge](https://github.com/NamelsMissing/mgu-chatgpt-bridge) | 2 | [BMW AI 助手（AI Companion）](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/mgu_chatgpt_bridge/)、[车辆数据总览（Vehicle Data）](sources/projects/NamelsMissing--mgu-chatgpt-bridge/apps/vehicle_data/) |
| [Nico1003/better-drive](https://github.com/Nico1003/better-drive) | 1 | [驾驶风格教练（Fahrstil-Coach）](sources/projects/Nico1003--better-drive/apps/drive_coach/) |
| [onurciner/bmw-id-cockpit-tube](https://github.com/onurciner/bmw-id-cockpit-tube) | 1 | [CockpitTube](sources/projects/onurciner--bmw-id-cockpit-tube/apps/onur_bmw_id_cockpit_tube/) |
| [onurciner/roi-cluster](https://github.com/onurciner/roi-cluster) | 1 | [ROI 仪表主题（Cluster Themes）](sources/projects/onurciner--roi-cluster/apps/roiteam_cluster_themes/) |
| [openringlabs/m-apps](https://github.com/openringlabs/m-apps) | 1 | [仪表挡位叠加（Center Gear Overlay）](sources/projects/openringlabs--m-apps/apps/gear_overlay/) |
| [p0nyque/mgu-custom-obd-indicators](https://github.com/p0nyque/mgu-custom-obd-indicators) | 1 | [F 系列仪表（F-Series Cluster）](sources/projects/p0nyque--mgu-custom-obd-indicators/apps/f_series_cluster/) |
| [Paget96/Paget96-Garage](https://github.com/Paget96/Paget96-Garage) | 9 | [车机健康面板（简中）（Health）](sources/projects/Paget96--Paget96-Garage/apps/p96_health/)、[车机待机面板（简中）（Standby）](sources/projects/Paget96--Paget96-Garage/apps/p96_standby/)、[车机抬头显示（简中）（HUD）](sources/projects/Paget96--Paget96-Garage/apps/p96_hud/)、[车机排气状态（简中）（Exhaust）](sources/projects/Paget96--Paget96-Garage/apps/p96_exhaust/)、[车机数据记录（简中）（Datalog）](sources/projects/Paget96--Paget96-Garage/apps/p96_datalog/)、[车机灯光面板（简中）（Lights）](sources/projects/Paget96--Paget96-Garage/apps/p96_lights/)、[车机电驱数据（简中）（Electric）](sources/projects/Paget96--Paget96-Garage/apps/p96_electric/)、[车机路况面板（简中）（Road Conditions）](sources/projects/Paget96--Paget96-Garage/apps/p96_roadconditions/)、[车机驻车视频（简中）（Video）](sources/projects/Paget96--Paget96-Garage/apps/p96_video/) |
| [PenguinDukeYDAuto/idrive7-EVAHUD](https://github.com/PenguinDukeYDAuto/idrive7-EVAHUD) | 1 | [EVA 抬头显示](sources/projects/PenguinDukeYDAuto--idrive7-EVAHUD/apps/eva_hud/) |
| [pinguinooo/idrive7-apps](https://github.com/pinguinooo/idrive7-apps) | 4 | [Adam 车机日志（Car Logs）](sources/projects/pinguinooo--idrive7-apps/revisions/f61faf19b25b/apps/adam_carlogs/)、[M Track 仪表（M Track Cluster）](sources/projects/pinguinooo--idrive7-apps/apps/adam_mtrack/)、[动力仪表（Engine Vitals）](sources/projects/pinguinooo--idrive7-apps/apps/adam_vitals/)、[换挡灯（Shift Lights）](sources/projects/pinguinooo--idrive7-apps/apps/adam_shiftlights/) |
| [pllanaio/mgu-browser](https://github.com/pllanaio/mgu-browser) | 1 | [车机浏览器（Browser）](sources/projects/pllanaio--mgu-browser/apps/mgu_browser/) |
| [Provenperformancesolutions/proven-apps](https://github.com/Provenperformancesolutions/proven-apps) | 4 | [Proven 加速计时（Proven Drag）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drag/)、[Proven 实时仪表（Proven Gauges）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_gauges/)、[Proven 暖机助手（Proven Warm-Up）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_warmup/)、[Proven 漂移记录（Proven Drift）](sources/projects/Provenperformancesolutions--proven-apps/apps/pps_drift/) |
| [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) | 1 | [地图仪表盘显示（Maps on cluster）](sources/projects/robertnisipeanu--idrive-apps/apps/robertn_waze_cluster/) |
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
| [thexozzz/idrive7-apps](https://github.com/thexozzz/idrive7-apps) | 1 | [G21 问候组件（G21 Hello）](sources/projects/thexozzz--idrive7-apps/apps/g21_hello/) |
| [tjmodsss/tjm-apps](https://github.com/tjmodsss/tjm-apps) | 5 | [TJM E39 M5 仪表（TJM E39 M5 Cluster）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/apex_dash/)、[TJM F30 仪表（TJM F30 Cluster）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/f30_cluster/)、[TJM XtraBoost 监控（TJM XtraBoost Guard）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/xtraboost_guard/)、[TJM 仪表主题（TJM Instrument Themes）](sources/projects/tjmodsss--tjm-apps/revisions/397d1c5db6fd/apps/zekai_cluster_themes/)、[仪表导航卡片（TJM Nav Card）](sources/projects/tjmodsss--tjm-apps/apps/cluster_nav_card/) |
| [tkdwns75757272-debug/m550-midnight](https://github.com/tkdwns75757272-debug/m550-midnight) | 1 | [M550i 午夜双表盘（M550i Midnight）](sources/projects/tkdwns75757272-debug--m550-midnight/apps/m550_midnight/) |
| [trnaslan/flexfuel-idrive8](https://github.com/trnaslan/flexfuel-idrive8) | 1 | [Flex Fuel 燃料数据](sources/projects/trnaslan--flexfuel-idrive8/apps/flex_fuel/) |
| [Vizualyse/idrive-apps](https://github.com/Vizualyse/idrive-apps) | 5 | [Moonlight 串流](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_moonlight/)、[Steam 客户端](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_steam/)、[Vizualyse Chromium（Browser）](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_chromium/)、[Vizualyse 仪表（Cluster themes）](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cluster/)、[Vizualyse 投屏（Cast）](sources/projects/Vizualyse--idrive-apps/apps/vizualyse_cast/) |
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

<details>
<summary>本地检查与发布</summary>

构建环境和发布流程见[维护指南](docs/releases.md)和[目录构建说明](tools/catalog/README.md)。应用目录和源码索引由脚本生成，中文来源清单随应用变更手动更新。浏览网站的生成和检查步骤见[本地预览指南](site/README.md)。

提交前用 `impact` 确认影响哪些组件，用 `capacity` 检查分支源还剩多少空间。查看安装包大小、定位重复文件和核对归档的方法见[容量检查与源码归档](docs/releases.md#容量检查与源码归档)。

```sh
python3 tools/build.py index
python3 tools/build.py check
python3 tools/check_source_repo.py
python3 tools/maintain.py impact
python3 tools/maintain.py capacity
python3 tools/test_maintain.py
npm ci --prefix tools/catalog --ignore-scripts --no-audit --no-fund
python3 tools/catalog/test_modules.py
python3 tools/catalog/test_catalog.py
python3 tools/catalog/test_someip.py
```

Releases 提供预构建包。选择 `main` 分支或安装标记为 `build: unit` 的应用时，由车机本地构建。依赖 BMW 私有 `oap-sdk` 的应用需要车机已有授权环境，仓库和发行包均不包含该 SDK。

</details>

## 致谢与许可

感谢各位开发者开源车机应用。早期的部分中文适配参考了小白仓库。

- [音乐封面背景](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/)采用 [GPL-3.0-or-later](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/LICENSE)，所用第三方代码见 [NOTICE](sources/projects/zhanyce--mgu-apps-zh/apps/zhanyce_comfort_art/NOTICE)。
- 其他应用、运行组件、字体及翻译资源沿用各自的许可证，详见[许可文件](licenses/)及项目目录。
- 本仓库的应用目录、构建工具和发布脚本采用 [MIT 许可证](LICENSE)。
