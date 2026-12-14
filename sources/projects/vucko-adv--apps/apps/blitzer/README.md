# Blitzer

Speed camera warnings on the BMW iDrive 7 instrument cluster: fixed cameras, red-light cameras and average-speed sections, for Serbia and its neighbours. The warning is drawn through cluster-render over BMW's own gauges, or over a Zeiger theme.

**Status: 0.8.0, the car's position to be tried in a car.** The camera data, the warning logic and the cluster picture work on the bench. The car's GPS position comes from sources the Store finds on the car itself when it builds the app (see "The position" below); which of them works is still to be seen in a car.

## What it shows

A capsule, 560 x 132 px (a new warning drawn at once; while it stays, only its numbers and bar, at most once a second, the distance in 50 m steps: the cluster fell behind with more), in the look the user picked on Dec 3 2026 (`cluster-design/blitzer/warnings`: make.js and its SVGs, drawn the same in badge.js), at the bottom centre of the cluster (or at the top, on the left or on the right: a setting):

- **A camera ahead:** the limit as a road sign, the distance, and a bar that empties toward the camera. A red-light camera shows a traffic light, a camera with no known limit shows a camera. The badge turns red, "USPORI", when the car is over the limit plus the tolerance (setting, 3 km/h by default).
- **An average-speed section:** the average so far, from the distance driven over the time, and the distance to the end. Red when the average is over the limit.

- **A motorway section** (roads.js, setting "Motorways", on by default): on every Serbian motorway the average is shown from junction to junction, as section control measures it. Example: on at Obrenovac, the average to Ub; at Ub it starts again for Ub to Lajkovac, then Lajkovac to Ljig, and so on. The badge shows the road's shield (A2), where to ("DO UB"), the average and the distance left, with a bar through the section. Joined from a slip road in the middle of a section, the average counts from there. A camera or a marked section within 600 m comes first.
  - Data: `build_packs.py` takes every motorway with an A ref in Serbia from OSM, Latin or Cyrillic ("А2"). It joins each carriageway way to way, with the road's real length, and the named junctions (Latin names: name:sr-Latn, or the Cyrillic written over). Junctions without a name, mostly rest areas, are not section ends. Dec 3 2026: 17 carriageways of A1, A2, A3, A4, A5, A7 and A8; the A2 runs whole from Surčin to Prilipac.

**When it warns:**
- About 30 seconds ahead (400 m at the least, 1.5 km at the most).
- Only for a camera ahead of the car, within 22° of its heading, wider when close.
- On a motorway carriageway, only for a camera within 30 m of a carriageway going the car's way (0.5.0, 0.6.0): the cone ahead is some 600 m wide at 1.5 km, and took in a town's 50 beside the motorway. Elsewhere, a camera over 250 m ahead only within 80 m of the line ahead.
- A camera is passed when it is behind the car, further again, or reached; a camera with no direction right beside it (the other carriageway's) goes quiet with it.
- Not in a country where camera warnings are not allowed (North Macedonia), unless the setting says so (at your own risk).
- **Sound** (0.6.0, sound.js): a chime from the car's speakers when a camera or a section comes, an alarm once over the limit, over the music (OAPGenericOverlay) or with the music stopped (OAPGenericInterrupt), through BMW's media player.
- Only for a camera on your side of the road, when its direction is known (a setting).
- Not again for a camera already passed, for 3 minutes.
- **Only on the camera's own road** (0.8.0, the user: a camera on a nearby street must not warn): each camera in the pack carries its road as a line, 1.5 km each way along it (build_packs.py `add_roads`: the camera's nearest way, a service road counted 12 m further, followed on into the joining way that turns least, under 50°; the main roads within 1.5 km are fetched so the line goes on). A camera warns only while the car is within 35 m of that line and running along it (alerts.js `roadOff`); past the line's ends the checks above decide. On the Serbian pack (Dec 8 2026): drives along the other roads within 200 m of each camera gave 424 false warnings with the old checks and 42 with the line; drives to each camera along its own road warned on 726 of 729 either way.
- **The GPS** (0.8.0): a fix further from the last good one than the car could have gone (its speed, at least 30 km/h, x 1.8, + 40 m) is a jump and is not used; three in a row are taken as the new place. The page shows the fixes per second, the last fix's age and the jumps this minute, and "Weak fix" with jumps, under 0.5 fixes/s or a fix older than 1.5 s.
- **Each kind** (0.8.0, Settings › What to warn about): off, a picture, or a picture with the chime: speed cameras and sections (picture, or with the chime), red-light cameras (with the chime by default), mobile spots, speed bumps and school zones (off by default; OpenStreetMap's traffic_calming bump/hump/table/cushion and hazard school_zone/children, warned about from 300 m). The alarm over the limit follows its own switch.
- **On the HUD too** (0.8.0, off by default): the sign or the kind's glyph and the distance, 300 x 132 on the "hud" target, redrawn at most once a second.

**The centre screen** is Blitzer's own page (`page.js`, a canvas screen in Zeiger's look: the header's tabs, glass cards, the same fonts; Blitzer's colour is the camera amber). **Drive:** the warning as the cluster shows it now, with a line in words under it (or "Road clear", "Waiting for GPS", "No GPS found"); the speed, the limit ahead and the warnings this drive; on the right the GPS (a tap opens Settings › GPS), the camera data and two switches, warnings on the cluster and the demo drive. **Cameras:** a card per country pack, the ones near the car in amber, and the four main kinds of warning drawn as on the cluster. **Settings:** groups on the left (Warnings, What to warn about, Roads, Sound, GPS, Demo, About), the open group's rows on the right. GPS lists the sources the Store found and the catalog's position names, page by page (a tap: the next). `node tools/blitzer/page_preview.js` draws every tab to PNGs from the built app (`dist/blitzer-page/`). **Demo drive** drives the car at real Serbian cameras, a section and the A2, with no car needed.

## The data

`packs/<cc>.json`, built by `tools/blitzer/build_packs.py` (Python 3, no packages):

- **OpenStreetMap through Overpass:**
  - nodes `highway=speed_camera`;
  - relations `type=enforcement` (maxspeed, average_speed, traffic_signals), with their device, from and to nodes.
- **Our own list** in `data/blitzer/<cc>_extra.json` (see its README): what OSM lacks. For Serbia that is mainly the motorways' average-speed sections and the newest Belgrade cameras.
- `packs/index.json` holds each pack's box. The app loads only the packs near the car, into a 0.05° grid.

Counts on Dec 3 2026: Serbia has 479 cameras (441 with a limit, 144 with a direction) and 5 average-speed sections. Packs are built for RS, BA, ME, MK, HR, SI, HU and BG. Romania, Greece, Albania and Austria timed out on a busy Overpass: `python tools/blitzer/build_packs.py ro gr al at` when it is quieter. Fresh data, from 0.7.0: a GitHub workflow (`.github/workflows/blitzer-packs.yml`) runs the build every Monday and commits the packs that changed to `data/blitzer/packs` (from 0.7.1; outside the app's folder, so a weekly commit is not a Store update; a pack with nothing new keeps its date). In the car, `updater.js` (app.json `internet: true`, through mgu-uplink) fetches that `index.json` from GitHub when the car is online (a minute after the start, every 15 minutes until it gets through, then every 12 hours), downloads each newer pack into the app's data folder and uses it from the next moment with no warning on. A pack that fails to download or parse, or has under half the cameras of the one it would replace, is not used. The build itself keeps the pack there when Overpass answers short or the axes fail. Run the workflow by hand from the Actions tab when a fix should go out at once.

**Licence:** the packs are OpenStreetMap data, under the ODbL. NOTICE says so, and so does the app's description. No other app's data or code is used. Paid databases (SCDB, Lufop) and Waze or Google are not used: their terms do not allow it in a published app.

## The position

`position.js`, `tools/store_build.py`.

Which SOME/IP field carries the car's own position on iDrive 7 is not documented and may differ between firmware versions. An app may only subscribe to interfaces listed in its app.json "signals", so the list must be right when the app is built. The Store builds the repo's apps on the head unit itself (mgu-repo.json "build": `tools/store_build.py <id>`), where the unit's catalog (`/etc/oap/someip/someip-interfaces.json`) can be read:

- For Blitzer, `store_build.py` finds every field and event whose data type holds a latitude and a longitude member. It ranks them: names that say the car's place (position, current, GNSS, WGS84, CCP, matched) up; destinations, POIs, routes, lists down. The best 6 go into `app.json` "signals" (each `_optional`, read-only) and `config.position`: `{ "iface", "inst", "name", "event", "poll", "lat": "path.to.latitude", "lon": "path.to.longitude" }`. Then the App Kit's build runs as for every app. Off the car nothing is added. `python3 tools/store_build.py --scan <catalog.json>` prints what it finds.
- The app watches all of them. It uses the one with a fix in the last 3 s that moved most (a destination never moves). When the path misses, the pair is found by its key names.
- Raw numbers get the scaling that puts them in the Balkans, else Europe, else anywhere: degrees, 1e-7, 1e-6, 2^31 per 180°, ms of arc (1e-7 and 2^31 per 180° differ by only 1.19, so the region decides).
- The heading comes from the way the car moved (8 m or more). The speed is the car's own (`Vehicle2.statusCarSpeed2`) while it is fresh.
- The page lists the sources found and what each does (sending, moving, stopped, error), the one in use marked `>`. Under them, as in 0.1, every catalog name that speaks of a position (also `data/position.txt`), for a car where no candidate gives one.

## Files

| File | What |
|---|---|
| `main.js` | starts everything: the cluster layer, the status lines, the settings |
| `page.js` | the page on the centre screen: Drive, Cameras, Settings |
| `position.js` | the position: the Store-found sources, the catalog list, the demo drive |
| `cams.js` | the packs near the car, the grid |
| `alerts.js` | which camera to warn about; the section average |
| `badge.js` | the picture |
| `sound.js` | the chime and the alarm through the car's audio |
| `updater.js` | newer packs from GitHub when the car is online (0.7.0) |
| `geo.js` | distance, heading, a point along a heading |
| `../../tools/blitzer/test_alerts.js` | made-up drives through every case: `node tools/blitzer/test_alerts.js` |

**Bench:** `BENCH_PORT=8079 node bench/server-win.js blitzer`, then turn on Demo drive.
