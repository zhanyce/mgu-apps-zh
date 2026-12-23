# 高德抬头显示增强

适用于配备原厂 HUD 的 BMW iDrive 7。引擎按 1920 × 720 的中控画面识别 CarPlay 高德地图，在 HUD 上显示转向、车道、限速和红绿灯倒计时。画面布局变化可能影响识别，请以道路标志和实际信号灯为准。

## 安装

1. 停车后，在 MGU Store 刷新[应用源和运行组件源](../../../../../README.md#在车机中添加来源)。
2. 确认已安装 `mgu-deploy` 0.8.0 及以上版本和「仪表盘渲染器」`cluster-render` 0.9.0 及以上版本。
3. 从运行组件源安装「高德 CarPlay HUD 引擎」`xu-amap-hud` 0.8.0。
4. 从应用源安装「高德抬头显示增强」`xu_amap_hud` 0.8.0。车机使用已有的 OAP SDK 构建控制面板。
5. 在车机应用中打开控制面板，确认 HUD 状态显示「已连接 cluster-render」，再打开 CarPlay 高德地图。可在面板中调整投射位置或关闭氛围灯联动。

## 后台服务与 U 盘记录

引擎以 root 身份随车机启动，读取中控画面和车辆信号。首次使用时，超速氛围灯提醒和诊断日志默认开启。

检测到可写 U 盘时，引擎会在 `bmw_captures/` 下保存数据。面板中的诊断日志开关只控制 `amap_hud_debug.log`。关闭后，引擎仍可写入 SOME/IP 接口定义、车辆信号和含车速、加速度、转速等数据的 CSV 文件。若不希望记录这些数据，使用时请拔出可写 U 盘。

## 来源

控制面板来自 [HXYerror/bmw-amap-hud v0.8.0](https://github.com/HXYerror/bmw-amap-hud/releases/tag/v0.8.0)，作者为 Xu。应用包的 [package.json](xu_amap_hud@0.8.0/package.json) 声明使用 [MIT 许可证](LICENSE)。[SOURCE.json](SOURCE.json) 记录上游提交和原始应用包摘要。

[运行组件源](../../../../../runtime/catalog.json) 直接引用上游发布的引擎包。服务的配置和数据写入行为见[引擎源码](https://github.com/HXYerror/bmw-amap-hud/blob/5544d54a13a85255d6d18b2ec15472b4f2461a7f/amap-hud/src/amap_hud_daemon.cpp)。
