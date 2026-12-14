# MGU widget app

<img src="apps/dorin_mguhome/icon.png" alt="MGU widget app icon" width="112">

Launch installed MGU Store apps from the iDrive 7 Home widget picker. Each widget on Home keeps its own assigned app. Developed by Dorin Dumitras.

## Installation

Add `dorindumitras/mgu-widget-app` as a GitHub source in MGU Store and select **Releases**. You can also add the [MGU Store catalog](https://github.com/dorindumitras/mgu-widget-app/releases/download/catalog/catalog.json) as a URL source.

Install **MGU widget app**. The catalog declares **MGU widget app Service** and **mgu-deploy** as dependencies. Open the app, refresh the list, then choose an app in the BMW Home widget picker.

[Version 0.2.9 packages and USB kit](https://github.com/dorindumitras/mgu-widget-app/releases/tag/v0.2.9) · [USB installation and testing](USB-TEST.md)

## Compatibility

Version 0.2.9 is a test release for **iDrive 7**, validated on a BMW G01. The launch worker checks for the verified MainApp profile. Other profiles return `UNIT_PROFILE_CHANGED` and need separate testing after a firmware update.

Seats 1.6.3 closed in both widget launch tests on the G01. Maps on cluster 0.6.12 launches intermittently. Open those versions directly from **All apps**.

## Widget behavior

MGU widget app adds separate entries to the original BMW widget picker. The service reads MainApp's current registry and selects local Store apps with one public entry point. It supports unnamed entries and resolves the current entry UUID when you tap a widget. Eligible apps can appear after installation or an update without updating MGU widget app. The app periodically synchronizes the catalog and shows the synchronization status.

The 64 reserved components have stable UUIDs. App-to-component assignments are written atomically and synchronized to disk in `/var/opt/dorin-mgu-home/state/providers.json`. An app that is removed keeps its reserved ID and appears unavailable. Assigned IDs are never reused for another app.

Apps with native BMW widgets continue to appear through their own integration. If an app gains a native widget after MGU widget app allocated it a component, the existing component keeps its placement and uses the suffix “MGU widget app”.

The widget shows the app's name, icon and a short description. When available, it shows saved results such as Warm-Up's cold starts, G-Force's peak reading, Virtual Dyno's last power and torque result, Brake Test's last stopping distance or Fault Scanner's last recorded fault count. Titles and images are retained across Home events. The widget updates cells when their content changes and redraws the large image when the icon changes or a new instance needs it.

An app can publish a short description through `mguHomeWidget.summary` in `package.json`. The field accepts a string or an object keyed by language, such as `en_GB` and `ro_RO`. For changing values, set `mguHomeWidget.snapshot` to `true` and atomically write `data/mgu-home-widget.json` in the app's data directory. The file is limited to 4096 bytes.

```js
{ schema: 1, expiresAt: Date.now() + 60000, text: { en_GB: '12 units', ro_RO: '12 unități' } }
```

MGU widget app reads the snapshot during periodic synchronization and shows the description once the snapshot expires. Apps with their own BMW widgets can continue to display live data through those widgets.

## Launch and service

The launch worker requests the app through AppStart, checks its UUID and mapped entry state, then confirms at least 800 ms in the foreground. It retries temporary read timeouts within the confirmation window and sends the open command once. If the app goes away during that interval, the widget directs the user to **All apps**. On a repeat launch, the worker can reuse the previous RHMI instance after verifying its UUID.

Version 0.2.9 prepares RHMI interfaces in groups of up to eight before sending the start request. Its diagnostics record when discovery finished, when startup was acknowledged and when the app first appeared in the foreground.

The service runs as root to read the MainApp registry and use the verified launch interfaces. Its Unix socket belongs to the installed app UID and uses mode 0600 inside a root-owned directory with mode 0711. The service writes its own assignments and RHMI resources. The app updates its widgets through the installed BMW SDK. The worker has a 45-second watchdog and checks the MainApp fingerprint before launching.

## Build and test

Run the following commands from the repository root.

```sh
python3 tools/build.py
python3 tools/test.py
```

The build produces the app and service packages, USB catalog and source archive. The USB catalog uses the same source identity as GitHub Releases. The app package links the SDK provided by MGU Store on the unit. The BMW SDK and native libraries are supplied by the unit.

The fifteen local test suites simulate the native interfaces. The IPC suite uses a temporary Unix socket. On-unit testing is described in [USB installation and testing](USB-TEST.md).

MGU widget app uses Romanian text for `ro_RO` and English text for other locales. The large widget can draw 8-bit RGB or RGBA PNG icons. The picker retains the app's original selection icon.

## Implementation notes

- Versions 0.2.0–0.2.2 sent an `Enabled` property that this StartWidget service rejects. Version 0.2.3 removed it from XML, JSON, live updates and saved metadata. Version 0.2.4 also stopped publishing `Widget`, `SelectionName` and `SelectionIcon` for empty slots, since `Visible=0` alone left them in the picker.
- Picker names use StringIds backed by stable resources. All supported language bundles include keys for the 64 slots. Icon updates keep their existing ResourceIds and update only the provider's own PNG resource. The large widget image is drawn separately. Icon caching after a target app update still needs visual verification.
- The widget adapter supports the public `createStartWidgetRhmiApplication` API from the tested SDK 26.23.1 and the older underscored variant. It handles the initial `SEND_EVENTS` once and routes events using both `componentId` and `spawnId`. The SDK continues handling general notifications such as `RESTORE_HMI`.
- The status screen reports catalog preparation, the BMW widget connection and delivery of the widget definitions. An API acknowledgement confirms delivery. Appearance in the picker is checked on the screen.
- Version 0.2.1 corrected a Node 8 UID/GID error from version 0.2.0. The upgrade hook recognizes that specific prior failure and starts the existing app's own service if needed. New installs follow the installer lifecycle.

The project uses the MIT license. See [NOTICE](NOTICE) and [LICENSE.kit](LICENSE.kit) for the bundled kit's attribution and license.
