# Maps on cluster

Shows your phone's navigation map on the instrument cluster of a BMW with
iDrive 7, or iDrive 8 with CarPlay. It can also show it on the head-up
display (experimental).

- **CarPlay:** Waze, Apple Maps, Google Maps or Yandex Maps.
- **Android Auto** on iDrive 7 supports Google Maps.

Whether your car and its software are supported can differ for CarPlay and
Android Auto. The app's **Status** for each tells you.

![The map on the cluster](../../docs/hud/cluster-map.jpg)

## 中文源 ID7 版的导航徽标

在 MGU Store 执行「设置 → 立即检查」，更新「地图仪表盘显示」至 **0.11.307 或更新版本**。第 4 项配合 M3 导航徽标实验工具 **0.1.1** 会提前加载车标，缩短开始和结束导航时的空白。工具 0.1.0 仍按原方式显示。

“导航时显示 ///M3”默认关闭。开启后，应用在仪表显示手机地图且 BMW 转向提示被隐藏时叠加标准 M3 原厂贴图。普通浏览和结束导航后由原车显示车标。此项设置在车机上保存，所有驾驶员共用。

1. 在百度地图中保持“CarPlay 仪表盘无图导航信息投屏”开启，让换挡提示（Redline）继续接收转向信息。
2. 在“地图仪表盘显示 → 常规”勾选“隐藏 BMW 转向提示”。
3. 在“导航时显示 ///M3”选择显示方式。

| 选项 | 显示方式 |
| --- | --- |
| 关闭 | 保留原车控制，新安装默认选中。 |
| 仪表顶部 | 使用全屏图层，右侧音乐卡片可能消失。全屏层被占用、与 HUD 共用场景或不可用时，改在地图内显示。 |
| 地图上沿 | 车标位于地图内，低于原厂位置。转向卡片设为“箭头下方”时保留上边距，设为“顶部”时缩小车标以避开卡片。 |
| 顶部保留原厂卡片 | 仅适用 ID7 原版仪表盘渲染器 `cluster-render` 0.11.0。选中后通过 MGU Store 检查并安装或升级 [M3 导航徽标实验工具](../../native/cluster-guide-m3/)。仅借用导航转向区域，不申请全屏图层。 |

### 启用第 4 项

1. 停车后选中“顶部保留原厂卡片”。如果升级前已经选中，请再点一次。浏览菜单、更新地图和开机恢复设置都不会触发安装。
2. 查看中控屏右侧提示。工具安装或升级完成后，重启 iDrive 主机一次。工具随共享渲染器在下次启动时生效，地图应用不会自动重启主机。
3. 让仪表显示手机地图，开始导航，查看此项的状态。以后可直接切换显示方式。

| 提示 | 检查方法 |
| --- | --- |
| 需要原版仪表盘渲染器 0.11.0 | 查看原来源的 `cluster-render` 版本。地图应用不会替换共用的渲染器。使用 Cockpit+ 专用渲染器时请保留现有配置。 |
| 请检查网络 | 确认 MGU Store 已添加 `zhanyce/mgu-apps-zh` 的发布版本，刷新来源，等商店空闲后再点一次第 4 项。 |
| 实验工具未生效 | 再点一次此项可检查安装状态。已安装时请确认是否重启过主机，以及原版渲染器版本。 |
| 实验工具已生效，等待导航转向区域 | 保持无图导航信息投屏和隐藏 BMW 转向提示开启，在手机上开始导航。 |
| 渲染器已确认显示车标图层 | 确认仪表顶部的车标是否完整。播放音乐并切歌，检查原厂卡片能否更新，同时检查 HUD 的转向提示。 |
| 车标图层不可用 | 检查导航是否仍在进行。仪表告警优先显示。该模式不会切换到全屏图层。 |

切换到其他选项会停止使用实验车标图层。商店已接收的安装会继续，工具可在「主机工具」中单独移除。应用随主机启动，关闭徽标时不连接仪表渲染器。应用不写入 HUD，也不改动手机传来的导航数据。

应用内置 [BMW KOMBI160 的 M3 纹理](package/assets/NOTICE.md)，无需联网下载。仪表顶部按原图 198 × 88 像素显示，含透明边缘和阴影。位置根据 ID7 实车照片估算，地图上沿模式会等比缩小。渲染器的回执只能确认软件图层状态，仪表的实际显示范围和裁切效果仍需实车确认。

## Install

1. In the [mgu Store](https://github.com/robertnisipeanu/mgu-store), install
   **Maps on cluster** from the `robertnisipeanu/idrive-apps` source (add the
   source if your Store doesn't list it). The Store installs everything it
   needs with it.
2. Restart the head unit when the Store asks.
3. In the car's settings, set **Instrument cluster > Central display area**
   to **Map view**.
4. Connect your phone and start navigation.

## iDrive 8 with CarPlay

Start with **Cluster**. Select the cluster's map view, connect CarPlay
and open your map app. The phone and BMW decide when a stream is
available. Try starting a route if the app sends no map while idle.
The app listens automatically, including after reconnecting.

- **Built in** means BMW already offers a cluster display. Leave it as is.
- On cars with cluster coding 7 and a compatible CarPlay build,
  **Patched** means the phone can be offered a display. The cluster still
  needs to request and decode it. This is experimental.
- **Waiting for the phone** means there is no live map stream. Select
  **Cluster and HUD** to mirror a live map. The HUD cannot start a map
  independently. Use **Size** and **Position** to adjust the copy.
- If the car is unsupported or the map stays blank, save logs after
  reconnecting. Include the phone app, route state and cluster view in
  the report. Leave BMW's coding alone.

The Android Auto, turn card, map colour and Apple Maps view controls
below apply to iDrive 7. BMW controls these features on iDrive 8.

## What happens automatically on iDrive 7

- Installing the app turns the map on for CarPlay and for Android Auto,
  each where your car supports it. You don't need to press anything.
- If a **Status** isn't `Patched` after the restart, see
  [If the map doesn't show](#if-the-map-doesnt-show).
- Updates keep it on.
- The map shows whenever your phone sends it. The app doesn't need to be
  open.

### Do I need to press Patch or Remove patch?

No. Leave them alone unless something is wrong.

- Press **Patch** when that phone type's **Status** says `Not patched`,
  `Removed`, `Update needed`, `Removed — head unit kept restarting` or
  `Removed — Android Auto crashed`. For any other Status, see
  [If the map doesn't show](#if-the-map-doesnt-show).
- **Remove patch** turns the map off for that phone type. Use it only if
  you want the map off, or to troubleshoot. It stays off, also after
  updates, until you press **Patch**.
- CarPlay and Android Auto are separate. If you only use CarPlay, leave
  Android Auto's buttons alone, and the other way round. Neither one
  affects the other.

## Settings

The app uses the head unit's display language. Highlight a setting to see
what it does on the right. **Show on**, **Turn card** and **Cluster map
colours** show the current choice under the heading. Press the controller
to open the list, turn it to preview a choice, then press to select it.
You can also tap a choice.

See the [iDrive 7 screenshots and controller recording](https://github.com/robertnisipeanu/idrive-apps/pull/303).

**General**

- **Show on:** where the map shows: **Cluster** (the default), **HUD
  (experimental)**, **Cluster and HUD (experimental)** or **Off**. The
  change is immediate. **Off** shows BMW's own content on both. On iDrive 8
  the cluster always shows the map itself, and Show on offers **Cluster**
  or **Cluster and HUD (experimental)**; the HUD map shows while the
  cluster shows CarPlay's map.
- **Own settings for this driver:** ticked, the current driver profile
  keeps its own display choice, HUD size, position and preference for
  showing the map over BMW's pop-ups.
  Show on and the HUD settings are greyed for a moment while the page loads
  the current driver's settings. Once any driver has own settings, they are
  also greyed for a moment after a driver change and while this checkbox's
  change is saved, and if the driver profile can't be read, they stay
  greyed and the page says `Driver profile can't be read`.
- **Map layouts: Applies at next phone connection:** an app you installed
  brought a map layout of its own; reconnect your phone to use it.
- **Hide BMW's turn box:** ticked (the default), BMW's turn-by-turn box on
  the cluster is hidden while the map shows.
- **Turn card** puts the next manoeuvre, arrival time and time left **At
  the top** (the CarPlay default) or **Below the arrow**. The arrival time
  follows iDrive's 12-hour or 24-hour clock. Choose **Off** to hide this
  card. Android Auto draws its own, so ours shows over it only once you
  choose a place.
- On supported CarPlay setups, **From map app (CarPlay)** gives the phone
  a wider area and lets the app draw its own directions. Each app decides
  what to show. The card can cover more of the map, Waze may omit it and
  Yandex may put the arrow to the left. Pick any of the other three choices
  to return to the centred layout. The Android Auto setting is preserved.
- **Size** scales our card from 75% to 150%. Without directions, moving
  it shows an example for 10 seconds. It does not resize directions drawn
  by the phone.
- **Show an example** previews our card on the cluster for 10 seconds.
  This button is hidden when the map app draws the card.
- While our turn card is on and the navigation guides with the map on the
  cluster, the cluster's central display area set to Off or Assisted
  Driving View leaves the card without manoeuvres; a line under these then
  says what to set: `Instrument cluster › Central display area: Map view or
  Route preview`.
- **Logs:** opens the Logs page (see below).

**Head-up display**

- **HUD map:** what the HUD map is doing.
- **Keep HUD map over BMW's pop-ups:** unticked (the default), the map steps
  aside while BMW's pop-ups and lists show on the HUD (calls, Traffic
  Camera Information, the media source list). Ticked, it
  stays. Unavailable on iDrive 8.
- **Size** adjusts the map width from 30% to 85% of the HUD in steps of 5%.
- **Move left**, **Move right**, **Move up** and **Move down** shift the
  map by 10 pixels per press. **Centre** resets its position and keeps
  the size you chose.

**CarPlay** and **Android Auto**

- **Status:** whether the map is on for that phone type.
- **Patch** and **Remove patch:** see
  [above](#do-i-need-to-press-patch-or-remove-patch).
- **Cluster map colours** (CarPlay only): **Dark** (the default) keeps the
  cluster map dark, as BMW has it; **Light** keeps it light; **Auto**
  follows the car's day and night.
- **Same Apple Maps view on both screens** (CarPlay only): the cluster
  shows Apple Maps as the head unit's screen does. It takes effect when the
  iPhone next connects; until then the row says **(from next connection)**.
  If CarPlay keeps disconnecting with it, it turns itself off and says so
  under the row.
- **CarPlay Wi-Fi** (CarPlay only): the Wi-Fi band your iPhone uses.
- **Zoom** (Android Auto only): a slider; to the left shows more map, to
  the right bigger text.
- **Hide phone's turn card** (Android Auto only): hides Google Maps' own
  turn card at the top of the map.

**Restart head unit** shows when a change needs a restart. Press it to
apply the change. Android Auto's changes all wait for it: set what you
want first, then restart once.

## If the map doesn't show

| If you see | Do this |
|---|---|
| `Status: Not patched` | Press **Patch**. |
| `Status: Update needed` | Press **Patch**. |
| `Status: Patched after restart` or `Removed after restart` | Restart the head unit. If **Restart head unit** shows on the app's page, press it. |
| `Status: Removed — head unit kept restarting` | The patch was removed because the head unit kept restarting. Press **Patch** to try again. If it happens again, [report it](#logs-and-reporting-a-problem). |
| `Status: Removed — Android Auto crashed` | The patch was removed because Android Auto crashed with it. Press **Patch** to try again. If it happens again, [report it](#logs-and-reporting-a-problem). |
| `Status: Removed` | You removed the patch. Press **Patch** to apply it again. |
| `Status: Not supported on this head unit` | Your head unit doesn't support the map. |
| `Status: Not supported — no cluster display` | Your car is coded without a cluster display. |
| `Status: Built in` | Your car's cluster shows the CarPlay or Android Auto map by itself. Nothing to patch. |
| `Status: Not supported — this cluster` | The map is made for another cluster than your car's. |
| `Status: Not supported — this CarPlay version` or `this Android Auto version` | The map can't be added to your car's version of CarPlay or Android Auto. A car software update may change that. [Report it](#logs-and-reporting-a-problem) with your logs. |
| `Status: Unavailable` | If it stays once the head unit has fully started, [report it](#logs-and-reporting-a-problem). |
| `Status: Failed — press Patch to try again` | Press **Patch**. If it fails again, [report it](#logs-and-reporting-a-problem). |
| `Status: Failed`, `Partly patched` or `Changed by another tool` | [Report it](#logs-and-reporting-a-problem). |
| `Cluster map: Off` | Check **Show on**: **Off** and **HUD (experimental)** keep the map off the cluster. Check that CarPlay's or Android Auto's Status is `Patched`. |
| `Cluster map: Waiting for the phone` | Connect your phone. |
| `Cluster map: Waiting for the phone's map` | Start navigation on your phone. |
| `Cluster map: Frozen` or `Stream lost` | Reconnect your phone: unplug it, or turn its Wi-Fi off and on. This can happen after you change the cluster's Central display area. |
| The map never shows on the cluster | Set **Instrument cluster > Central display area** to **Map view**. With Route preview or Assisted Driving View the cluster's own content takes the centre. |
| `Cluster map: Error` or `Unavailable` | [Report it](#logs-and-reporting-a-problem). |
| `HUD map: Disabled after errors` | Update **Cluster renderer** in the Store. The cluster map keeps working. |
| CarPlay audio cuts out and `CarPlay Wi-Fi: 2.4 GHz` | On your iPhone, turn Wi-Fi off and on. |

## Logs and reporting a problem

1. Open **Logs** on the app's page.
2. Press **Save logs**.
3. Turn on the car's Wi-Fi hotspot and connect your phone to it.
4. Scan the QR code on the right or open the **Address** on the left.
   Download the newest file. The list shows the time in UTC and the size
   of each saved file, newest first.
5. Open an issue at
   [github.com/robertnisipeanu/idrive-apps/issues](https://github.com/robertnisipeanu/idrive-apps/issues):
   say what you saw, what you expected, your car model, and attach the file.

The file holds the map's logs and the head unit's recent messages. Your
car's VIN, network and device names and addresses are removed from it.

If you are asked for a capture: press **Start capture**, reconnect your
phone, wait until the problem shows, then press **Save logs**. The capture
stops by itself after 5 minutes.

## Remove

In the Store, remove the **Maps on cluster** app, then the **Maps on
cluster** tool. The original CarPlay and Android Auto come back at the next
head-unit restart.

## For developers

The map service and the patches are in
[waze-on-cluster](../../native/waze-on-cluster).

### Languages

The app is in the head unit's display language, every one the iDrive 7 HMI
offers: English (UK, US), German, Dutch (also Flemish), Danish, Swedish,
Norwegian, Finnish, Polish, Czech, Slovak, Slovenian, Hungarian, Romanian,
French (France, Canada), Italian, Turkish, Spanish (Spain, Latin America),
Portuguese (Portugal, Brazil), Greek, Russian, Ukrainian, Indonesian,
Vietnamese, Japanese, Korean, Simplified Chinese (also Cantonese
simplified), Traditional Chinese (also Cantonese traditional), Arabic,
Hebrew and Thai. A word a language has no translation for is English.

A language is one file, `locales/<code>.json`: the HMI's languages it is
for (`CommonTypes.Language`), its RHMI text files (named as the oap-sdk
names those languages) and its words, each keyed by the English (`{0}`,
`{1}` stand for the values):

```json
{ "hmiLanguages": ["DEUTSCH"], "rhmiTexts": ["de_DE"],
  "words": { "Status: {0}": "Status: {0}", "Save logs": "Logs speichern" } }
```

`node tools/build.js` writes them into the app (`src/locales.js`) and into
the RHMI text files, which hold the tile's name and the Logs page's title.
`node tools/test_i18n.js` checks that every language has every word with
the same `{n}`, and every HMI language its text file.

### iDrive 8 controls

[Watch the display selection and HUD controls](docs/id8-controls.mp4)

The emulator recording is sped up. The Logs screenshot shows the service
disconnected to keep the private download address out of the image.

| iDrive 8 | Emulator |
|---|---|
| General and display selection | ![](docs/id8-main-general.png) |
| HUD size at 75% | ![](docs/id8-main-hud.png) |
| CarPlay and Android Auto on a cluster with built-in support | ![](docs/id8-main-carplay.png) |
| Logs | ![](docs/id8-logs-page.png) |

### iDrive 7 settings previews

Each focusable setting has an entry in `src/previews.js`. Keep the choices
in the same order as the native value list. The header and the initial
highlight show the saved choice with its own caption and picture. Keep the
three-choice and four-choice Turn card lists in sync. Only the latter
includes the CarPlay map app, and the head unit shows one list at a time.
The Logs page uses the download address to generate its QR code on demand.

- Translate captions in `locales/` and run `node tools/gen_locales.js`.
  The preview has room for three lines. `node tools/test_i18n.js` checks
  the captions and the single-line choice labels in every language.
  It estimates widths by default. Set `BMW_FONT` to a local copy of
  `BMWTALG.ttf` to measure glyphs in that font. Check wrapping on the
  head unit too, especially where it uses fallback fonts.
- The SDK loads `preview-*.png` from
  `package/rhmiData/variantGroups/Common/images/`. Each illustration
  uses the top 419 pixels of a 957 × 639 transparent canvas so the caption
  stays clear. Run `python3 tools/make_previews.py` with Pillow built
  with libimagequant to redraw the set.
- `node tools/test_page.js` checks coverage, focus changes, image dimensions
  and QR replacement on iDrive 7. Hmi8 has its own RHMI description with a native drop-down and a square QR preview.

### Build and test

```sh
node tools/test_control.js           # the socket client against fake sockets
node tools/test_page.js              # the page against a fake SDK and HMI
WOC_PAGE_HMI=ID8 node tools/test_page.js   # the same with iDrive 8's page
node tools/test_profiles.js          # the driver profiles against fake sockets and SessionManager
node tools/test_m3.js                # 导航徽标、显示位置与渲染器状态
node tools/test_i18n.js              # every language: its words, placeholders, RHMI text files
node tools/build.js                  # robertn_waze_cluster@<version>.src.tgz
node tools/build.js --sdk <donor>    # also robertn_waze_cluster@<version>.tgz
```

The app ships as a source package (`mgu-app.json`; `"build": "unit"` in the
catalog). The repository carries no oap-sdk, which is BMW's: the head unit's
deploy tool links the app against the unit's own oap-sdk. To build the OAP
tgz locally, pass a donor bundle with `--sdk` (or `MGU_SDK_DONOR`), for
example the one `mgu-deploy.sh sdk-donor` takes from the unit. The tests
need no donor.

`node tools/fakes.js <render.sock> <patch.sock>` runs both fakes by hand;
Enter starts or stops a fake CarPlay stream.

| Path | |
|---|---|
| `src/robertn_waze_cluster.js` | the app |
| `src/i18n.js`, `src/locales.js` | the words in the display language; the languages, written from `locales/` |
| `locales/<code>.json` | a language's words (Languages) |
| `src/waze_cluster_control.js` | the render and patch socket clients and the status logic |
| `src/logs_control.js` | the logs socket client |
| `src/profile_sync.js` | the driver profile in use and its own map settings |
| `src/m3_overlay.js`, `src/m3_badge.js` | 中文源 ID7 导航徽标的显示条件、位置与纹理解码 |
| `src/cluster_render_client.js` | [上游仪表渲染客户端](https://github.com/robertnisipeanu/idrive-apps/blob/1c96bd5ed9ee2f55806612e514f4111ed0dfbaf3/native/cluster-render/js/cluster_render_client.js)（MPL-2.0，见 `package/LICENSE-cluster-render.txt`） |
| `src/qr.js`, `src/qrcodegen.js` | the QR code PNG; Project Nayuki's generator (MIT, `LICENSE-qrcodegen.txt`) |
| `src/previews.js` | illustrations and captions for settings, choices and Logs |
| `tools/` | build, fakes, tests, artwork and text measurement |
| `package/` | the package tree (manifest, RHMI UI, config, CHANGELOG) |

### License

GPL-3.0-or-later (`LICENSE`). Third-party files keep their own licenses.

The BMW M3 texture is a separate asset. See [asset attribution](package/assets/NOTICE.md).
