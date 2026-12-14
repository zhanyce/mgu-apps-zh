# X5 MGU Companion — BMW X5 xDrive45e · iDrive 7

This repository contains two separate MGU Store apps: **X5 Drive** adds a speed and trip page on the centre screen; **X5 Driver Display** offers original designs for the driver's instrument cluster using `cluster-render`.

> Unofficial community software, not made or approved by BMW. Custom cluster overlays are not safety equipment. Choose **BMW's original display** to restore the factory view. Configure apps only while parked.

## What it does

- Ten speed layouts in one settings menu: a modern horizon scale (the default), sport dial, classic needle, large digital, circular ring, sport bar, segmented bar, clean arc, vertical scale and minimal digital.
- Four restrained colour themes, km/h or mph, and a selectable dial scale.
- A compact trip log: distance, moving time, top speed and up to ten completed drives.
- Optional hybrid charge figures from the X5's battery control unit. The app sends only a read-only UDS `ReadDataByIdentifier` request for DID `DDBC`, at most once a minute while the app is visible. If no fresh reading arrives for two minutes, the old value is hidden and marked stale.
- Trip statistics stay in the MGU app's private data directory. The app does not save GPS coordinates, routes, VINs, video or camera images.
- A clearly marked demo mode for the desktop preview. It is off by default and demo samples are never saved as trips.
- **X5 Driver Display 1.8.3:** four cluster designs: M Digital and Hybrid Map preserve BMW's bottom information strip at the G05-measured y=646 edge; M Track tests full 720px coverage with a custom footer; E46 Classic keeps the y=590 conservative control. Live camera video and turn-signal state are not exposed to this app. See the [cluster setup guide](CLUSTER-SETUP.ar.md).

<p align="center">
  <img src="docs/preview/speed.png" alt="X5 Drive speed screen, desktop preview with DEMO badge" width="100%"><br>
  <sub>Desktop preview with synthetic speed data; the DEMO badge is visible.</sub>
</p>

<p align="center">
  <img src="docs/preview/hybrid.png" alt="X5 Drive hybrid summary, desktop preview" width="100%"><br>
  <sub>Hybrid battery data is unavailable in the desktop preview and is shown as unavailable.</sub>
</p>

## Vehicle and firmware target

The app catalog declares **iDrive 7 (ID7)**. The development target is the owner's **2022 BMW X5 xDrive45e**, MGU `P18_23w44.2-1-3 mgu-high`, shown in the supplied system-information photo. The vehicle's 360° camera and Apple CarPlay/Waze setup do not change the app's signal requirements.

The owner reported overlapping cluster graphics and partially visible factory readouts. Research of a separate cluster app measured on a G05 X5 xDrive45e identifies the OEM strip start at y=646. Version 1.8.3 compares that boundary, full 720px coverage, and an E46 Classic control ending at y=590. The newly arranged layouts still need an in-car check on the owner's vehicle.

## Install through MGU Store

For the driver's cluster, follow the [short cluster installation guide](CLUSTER-SETUP.ar.md); it explains the required `cluster-render` component.

For the centre-screen app, add `cauliflowermossgrape/idrive7-apps` and this repository (`ahmad-abuzeineh/x5-mgu-companion`) in MGU Store, then install **X5 Drive**. MGU Store builds the app on the head unit using its own BMW SDK donor.

The red **Stop all** row is a shared MGU kit emergency stop, not an X5 Drive setting. The first press arms it; a second press within five seconds stops the kit apps' work with the car. Press the red resume row once to continue. It does not uninstall apps or erase trip history. X5 Drive honors this stop by pausing battery queries.

### First check in the car

- While parked, open the app and confirm the three pages appear without a `DEMO` badge. Compare the speed and battery figures with the factory displays.
- On Hybrid, `--` or “Waiting for battery data” means no live reading arrived; the app does not guess a value.
- Keep the factory instrument cluster visible. After a normal drive without touching the screen, review the trip summary once parked.
- If the app does not open, share the MGU Store error text or a screen photo; do not send your VIN or SDK files.

The GPU renderer is optional. If it is already installed, X5 Drive can use it for smoother animation; without it, the app falls back to the MGU's software display path. The app does not require an extra system component.

The repository intentionally does not contain BMW's proprietary OAP SDK or an app package built from someone else's donor. A desktop preview is not an installable `.mgu` package. MGU Store's on-unit build is the supported install path for this source.

## Optional desktop preview

With Python 3.12 and Node.js installed:

```sh
python kit/tools/build.py --preview-only x5_drive
node kit/tools/preview.js dist/x5_drive preview wait=6 render BTN_PAGE render BTN_PAGE render
node tests/test_trip.js
node tests/test_format.js
node tests/test_speed_styles.js
node tests/test_readonly_diag.js
node tests/test_battery_view.js
node tests/test_store_manifest.js
```

`--preview-only` creates a software-rendered development build without BMW's SDK; it cannot be installed in the car. GitHub Actions runs the trip accounting and diagnostic-guard checks, then builds and renders this preview on pushes and pull requests.

## Known limits and excluded integrations

- **Waze:** This release does not mirror CarPlay maps onto the driver cluster. Continue using Waze through Apple CarPlay.
- **360° cameras / dashcam:** the car's camera picture uses BMW's AVB video path; an ordinary MGU app cannot directly record that stream. BMW's own Drive Recorder is the preferred option when equipped: BMW says OS 7 vehicles need Parking Assistant Plus (`SA 5DN`) and Drive Recorder (`SA 6DR`), or a market-dependent ConnectedDrive upgrade. It records the vehicle surroundings and can export clips to USB. Check **Apps → All apps → Drive Recorder** or the ConnectedDrive Store; having a 360° camera does not by itself confirm that the recorder is enabled. Without BMW's recording service and signed provisioning, X5 Drive does not capture camera video. [BMW Drive Recorder requirements](https://bmw-digital.my.site.com/bmwlt/s/article/Apps-OAP-BMW-Drive-Recorder-Operating-principle-fWDTB) · [BMW activation steps](https://faq.bmwusa.com/s/article/How-do-I-activate-BMW-Drive-Recorder-BWpeE?language=en_US).
- **Exterior lights:** your photo shows **Light Show 0.5.2** from `eroobeeroo/idrive7-apps`. Some patterns depend on the lamps/modules identified by its Lamp check. The author reports about 300 ms per sequential diagnostic command, so lowering step time cannot remove the delay. Enable **Only while parked** and use only lamps that passed Lamp check; that guard checks speed (stopping above 3 km/h), not gear P. Put the car in P yourself before starting a show. [Correct source and guide](https://github.com/eroobeeroo/idrive7-apps/tree/main/apps/light_show).
- **YouTube/video:** RideTube's maintainer reports a test on one X5 xDrive45e G05 with firmware `P18_23w44.2-1-3`, matching the owner's MGU version. It is a separate experimental app, not part of X5 Drive. Its parked gate checks speed only (a reading older than five seconds is treated as driving), so it does not verify P; its video-while-driving setting must stay off. This compatibility report is not a test on the owner's car. [RideTube and its test notes](https://github.com/JustAnotherPU/ridetube).
- **Stricter parked-video option:** [MGU Media Client](https://github.com/leschi/mgu-media-client) hides the picture unless speed is below 1 km/h and the selector is in P; missing or stale vehicle data counts as not parked. It plays from a Jellyfin server. Its optional YouTube AirPlay route is documented as not yet tried in a car, and this project has not been checked on the owner's X5. It is a candidate to evaluate if a P-only video gate matters more than direct YouTube playback.
- **Cabin lights:** interior light control is a separate, model-dependent integration and is not included.
- **HUD:** X5 Drive does not modify the HUD. HUD Widgets is a separate app that also uses `cluster-render`; verify the cluster app first.

## Safety, privacy and removal

X5 Drive reads speed and optional hybrid charge through a read-only allow-list and does not send driving-control commands. X5 Driver Display draws a screen overlay through `cluster-render` and reads car signals; it does not command steering, brakes, driving or lights. BMW warning visibility over a custom design is not verified on the target car; select **BMW's original display** to return to BMW's cluster.

The MGU stores the current trip and the latest ten completed trips locally under the app's own data directory. To remove the app, use MGU Store's **Remove** action. The trip file is removed with the app's data. An MGU firmware update or a change in the Store's donor SDK may require rebuilding or a new compatibility check.

## Development and licensing

The MGU Store catalog is `mgu-repo.json`. The centre-screen app is under `apps/x5_drive/`; the cluster app and drawing modules are under `apps/x5_cluster_themes/` and `shared/`. The cluster app keeps upstream MIT notices in its own `LICENSE` and `NOTICE`.

## Version history

- **X5 Driver Display 1.8.3** — Compare the G05-measured y=646 boundary, a full 720px panel with a replacement footer, and the y=590 control.
- **X5 Driver Display 1.8.1** — Separate the app-widget boundary from background coverage so stock gauge artwork can be covered while keeping BMW's bottom information strip.
- **X5 Driver Display 1.8.0** — Remove custom widgets from the lower reserved row to reduce overlap with factory readouts.
- **X5 Driver Display 1.6.0** — Replace the old dashboard themes with M Digital, M Track, E46 Classic and Hybrid Map; use 46 speed/RPM scale intervals inside a single shader layer and preserve the seat-belt warning opening.
- **X5 Driver Display 1.6.1** — Split cluster readouts into compact left, centre, and right renderer sheets to reduce shared pixel-memory pressure and avoid partially drawn designs.
- **X5 Driver Display 1.4.0** — Replace the 14 earlier looks with M Sport, Neo Twin and Hybrid Map; add independent clock, battery and engine/oil temperature switches; reserve a central Waze map window in all three layouts.
- **X5 Driver Display 1.3.8** — Cover the original BMW bottom-strip readings by default and keep a clear opening for the seat-belt warning; restore the original strip with the existing setting.
- **1.0.4** — Add ten selectable speed layouts, make very short trips readable in metres/feet and seconds, accept a single live moving sample when starting a trip, and pause battery polling while the shared MGU Stop all is active. This release needs an in-car update check.
- **X5 Driver Display 1.3.6** — Remove the incorrect 90-degree rotation from the static gauge tracks, match their radius to the live shader, and strengthen the warm RPM and cool speed colors after the owner's in-car check showed the prior fix was still wrong.
- **X5 Driver Display 1.3.5** — Added distinct colors to the segmented tracks; the in-car check then showed their angles did not match the live arcs. Corrected in 1.3.6.
- **X5 Driver Display 1.3.4** — Add static segmented gauge tracks behind Vantage's live speed and RPM arcs and draw the cluster picker previews as native vectors.
- **X5 Driver Display 1.3.3** — Fix a layer-budget issue by spreading Vantage and Roadline across renderer connections within the car's per-connection layer limit. Needs confirmation on the target X5.
- **X5 Driver Display 1.3.2** — Add an in-app QR log entry to diagnose the missing cluster arcs reported on the target X5.
- **X5 Driver Display 1.3.1** — Increase the visibility of the stationary arc scales; the target X5 photo later confirmed the arcs are still missing.
- **X5 Driver Display 1.3.0** — Add Vantage Hybrid, a dual-arc sport layout with hybrid battery, range, speed and engine RPM, using the renderer's atlas-text effect path. Fourteen original designs total. The target X5 still needs an in-car verification.
- **X5 Driver Display 1.2.0** — Add three original hybrid-ring, sport-arc and geometric cluster designs, for thirteen total; make Halo Hybrid the default. Live readings and on-car compatibility still require verification on the target X5.
- **X5 Driver Display 1.1.0** — Add ten original driver-cluster designs, a simplified selector page, live-speed availability status, and conservative defaults. Requires `cluster-render` and an in-car X5 45e check before compatibility is confirmed.
- **1.0.3** — Require two consecutive moving samples before starting a trip, discard unconfirmed starts carried over from older builds, and pause battery polling while the shared MGU Stop all is active. The owner confirmed that 1.0.2 opens on the target car; the 1.0.3 changes still need an in-car update check.
- **1.0.2** — Hide hybrid charge readings after two minutes without an update and add a freshness check plus a simple in-car checklist.
- **1.0.1** — Put the battery query behind the read-only diagnostic allow-list, make the renderer optional, and validate the MGU Store catalog in CI.
- **1.0.0** — Initial ID7 source package: three speed layouts, four themes, local trip summaries and optional low-rate read-only hybrid charge display.

