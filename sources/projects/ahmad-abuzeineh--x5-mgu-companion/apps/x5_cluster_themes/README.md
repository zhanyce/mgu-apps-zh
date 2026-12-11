# X5 Driver Display

An MGU Store app for BMW iDrive 7 with four sporty, readable cluster designs:

- **M Digital** — angular blue and red speed/RPM scales, central speed and gear, and compact hybrid readings.
- **M Track** — central speed with a tachometer ring and battery/range side gauges.
- **E46 Classic** — twin speed and RPM dials inspired by the E46 M3, with a clear centre for the gear or map.
- **Hybrid Map** — centred Waze window with battery and range gauges at the sides.

The iDrive 7 `panel` layer sits over the stock gauges but below BMW's factory telltales and pop-ups. Research of a working G05 X5 xDrive45e cluster app places the factory information strip at y=646. Version 1.8.3 compares three ways of handling that area: **M Digital** and **Hybrid Map** end at the measured y=646 edge and leave BMW's row visible; **M Track** fills the full 720px panel and replaces that row with a compact time, range and outside-temperature footer; **E46 Classic** stops at y=590 as a conservative control. This makes the lower-row difference visible across designs instead of assuming one boundary fits every car. Turn on **Show Waze map inside the theme** in the Map tab; compatible Waze-on-Cluster and `cluster-render` installations are required. The map appears in the centre window.

The Settings tab has independent switches for the clock, battery gauge, and engine/oil temperatures. Readings are read-only. A value appears as `--` when the car or renderer has not supplied it. Demo values and automatic startup are off by default. Select **BMW's original display** to remove the overlay.

Version 1.8.3 adds a full-panel M Track experiment alongside the measured y=646 and conservative y=590 strategies. The source geometry comes from a separate app tested on a G05 X5 xDrive45e; these updated drawings still need verification on the owner's car. Version 1.8.2 compared y=646 with the 590px control. Version 1.8.1 separated widget placement from background coverage. Version 1.8.0 removed app widgets from the lower reserved row. Version 1.7.0 added compact renderer sheets and position checks around BMW and M-car areas.

This app cannot access the car's live front, rear, or side camera video, nor the turn-signal state. Camera views therefore are not offered as dashboard widgets. Camera video remains under the car's own camera system and safety rules.

## Requirements

- BMW MGU / iDrive 7 and MGU Store.
- `cluster-render` from `robertnisipeanu/idrive-apps`.
- For the map: compatible **Waze on Cluster** and `cluster-render` versions, as reported in the app's Map tab.

## Build and in-car review

The drawings and picker previews are generated from `design/generate.js`. The generator rejects non-background widgets that overlap measured factory zones or extend below the visible dashboard area. A desktop preview build checks package preparation, but it cannot confirm the cluster's actual brightness, sensor availability, map placement, or warning visibility in a specific X5. Keep BMW's original display available and make any in-car review while parked.

The centre-screen picker and some rendering code are adapted from the MIT-licensed [bimmer-lab/apps Cluster Themes](https://github.com/bimmer-lab/apps/tree/main/apps/cluster_themes); the `cluster-render` client has its own license. See `LICENSE` and `NOTICE` for attribution.

## Build

```sh
node apps/x5_cluster_themes/design/generate.js
python kit/tools/build.py --preview-only x5_cluster_themes
```

The local preview build is not installable. MGU Store creates the installable package on the head unit.
